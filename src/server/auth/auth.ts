import "server-only";
import { betterAuth } from "better-auth";
import { and, eq } from "drizzle-orm";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import { verifyJWT } from "better-auth/crypto";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins";
import { consentCopy } from "@/config/consent";
import { userModerationCopy } from "@/config/content";
import { isDemoEmail } from "@/config/demo";
import { siteConfig } from "@/config/site";
import { db } from "@/db";
import { account, rateLimit, session, twoFactor as twoFactorTable, user, verification } from "@/db/schema";
import { env, features, siteUrl } from "@/lib/env";
import { sendEmail } from "@/server/services/email";
import { emailTemplates } from "@/server/services/email/templates";
import { recordConsent } from "@/server/services/consents";

const vercelOrigins = [process.env.VERCEL_URL, process.env.VERCEL_BRANCH_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL]
  .filter(Boolean)
  .map((h) => `https://${h}`);

const isDev = env.NODE_ENV !== "production";
const LOCAL_ORIGIN =
  /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\]|10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}|[a-z0-9-]+\.local)(:\d+)?$/i;

export const auth = betterAuth({
  appName: siteConfig.name,
  // In dev, infer the base URL from the request so any port (3000, 3100, …) works.
  baseURL: env.BETTER_AUTH_URL ?? (isDev ? undefined : siteUrl),
  secret: env.BETTER_AUTH_SECRET,
  trustedOrigins: (request) => {
    const origin = request?.headers.get("origin");
    const devOrigin = isDev && origin && LOCAL_ORIGIN.test(origin) ? [origin] : [];
    return [siteUrl, ...vercelOrigins, ...devOrigin];
  },
  database: drizzleAdapter(db, { provider: "pg", schema: { user, session, account, verification, rateLimit, twoFactor: twoFactorTable } }),
  /**
   * Brute-force protection. The default memory store is useless on Vercel (every function instance keeps its own
   * map), so counters live in Postgres. Limits are per IP+path: generous for normal browsing, tight on the
   * endpoints that guess credentials.
   */
  rateLimit: {
    enabled: true,
    storage: "database",
    modelName: "rateLimit",
    window: 60,
    max: 120,
    customRules: {
      "/sign-in/email": { window: 300, max: 10 },
      "/sign-up/email": { window: 3600, max: 5 },
      "/forget-password": { window: 3600, max: 5 },
      // Better Auth 1.7 の再設定リクエストはこのパス（旧名 /forget-password のルールだけでは効いていなかった）
      "/request-password-reset": { window: 3600, max: 5 },
      "/reset-password": { window: 3600, max: 5 },
      // メールを送る窓口（#16）: 他人のアドレスへ確認メールを連打させない
      "/change-email": { window: 3600, max: 5 },
      "/send-verification-email": { window: 3600, max: 5 },
    },
  },
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    autoSignIn: true,
    /**
     * パスワード再設定（/forgot-password → メール → /reset-password）。登録の無いアドレスでも同じ応答を返すので、
     * 会員かどうかは外から分からない。デモアカウントには送らない（共有のアカウントを誰かが乗っ取れないように）。
     */
    sendResetPassword: async ({ user, url }) => {
      if (isDemoEmail(user.email)) return;
      await sendEmail(emailTemplates.passwordReset({ to: user.email, name: user.name, url }));
    },
    resetPasswordTokenExpiresIn: 60 * 60,
    // 乗っ取られて再設定した場合に、乗っ取った側のログインも切れるように
    revokeSessionsOnPasswordReset: true,
  },
  /**
   * メールアドレスの確認（#16）。登録時に確認メールを送るが、確認前でもログイン・購入はできる（打ち間違いに気づいて
   * 直せるようにするのが目的で、締め出すためではない）。未確認はアカウント設定に出て、そこから再送・変更できる。
   * アドレス変更の確認メールもここを通る（新しいアドレスへ送る。リンクを開くまで変更されない）。
   */
  emailVerification: {
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    expiresIn: 60 * 60 * 24,
    sendVerificationEmail: async ({ user: u, url }) => {
      if (isDemoEmail(u.email)) return;
      // 変更のときは Better Auth が user.email を新しいアドレスに差し替えて渡してくる
      const current = await db.query.user.findFirst({ where: eq(user.id, u.id), columns: { email: true } });
      const changing = Boolean(current && current.email !== u.email);
      await sendEmail(
        changing
          ? emailTemplates.changeEmail({ to: u.email, name: u.name, url })
          : emailTemplates.verifyEmail({ to: u.email, name: u.name, url }),
      );
    },
  },
  user: {
    // 新しいアドレスに届いたリンクを開いたときに切り替わる（確認前の即時変更 updateEmailWithoutVerification は使わない）
    changeEmail: { enabled: true },
    additionalFields: {
      role: { type: "string", required: false, defaultValue: "customer", input: false },
      phone: { type: "string", required: false },
      // 運営による利用停止（#21）。getSessionUser が見て、停止中ならログインしていない扱いにする
      suspendedAt: { type: "date", required: false, input: false },
    },
  },
  /**
   * 利用停止中（#21）の人にはセッションを作らない。パスワード・二段階認証・メール確認後の自動ログインなど、
   * ログインの入口がどれでもここを通る。停止した時点のセッションは運営の操作（setUserSuspended）で消す。
   */
  databaseHooks: {
    // 会員登録＝規約への同意（Phase 5 ⑥）。登録の入口（/sign-up/email）は同意なしだと下の hooks.before で断る
    user: {
      create: {
        after: async (u) => {
          await recordConsent({ userId: u.id, context: "signup" });
        },
      },
    },
    session: {
      create: {
        before: async (s) => {
          const u = await db.query.user.findFirst({ where: eq(user.id, s.userId), columns: { suspendedAt: true } });
          if (u?.suspendedAt) throw new APIError("FORBIDDEN", { message: userModerationCopy.suspendedLogin });
        },
      },
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30,
    updateAge: 60 * 60 * 24,
    // Authorization must reflect role changes / revocations immediately, so every request
    // validates the session against the DB (1 indexed lookup; functions are colocated with the DB).
    cookieCache: { enabled: false },
  },
  hooks: {
    /**
     * The seeded demo accounts share a password that ships in the repo, so hiding the buttons on /login is not
     * enough: once demo mode is off (go-live), they must not be able to sign in at all, even if the rows are
     * still in the database.
     */
    before: createAuthMiddleware(async (ctx) => {
      // 共有のデモアカウントのアドレスを誰かが自分のものに変えて乗っ取れないように（#16）
      if (ctx.path === "/change-email") {
        const s = await getSessionFromCtx(ctx);
        if (s && isDemoEmail(s.user.email)) throw new APIError("FORBIDDEN", { message: "デモアカウントのメールアドレスは変更できません" });
      }
      // 規約に同意していない会員登録は受け付けない（フォームを通らない直接の呼び出しも）。同意の記録は databaseHooks.user.create
      if (ctx.path === "/sign-up/email" && ctx.body?.agreeTerms !== true) throw new APIError("BAD_REQUEST", { message: consentCopy.required });
      if (features.demo) return;
      const email = typeof ctx.body?.email === "string" ? ctx.body.email : "";
      if (email && isDemoEmail(email)) {
        throw new APIError("UNAUTHORIZED", { message: "このアカウントは無効です" });
      }
    }),
    /**
     * アドレス変更のリンクを、変更した本人がログイン中に開いたら「確認済み」にする（#16）。
     * Better Auth 1.7.16 からは変更前の確認状態のままになる。他人が自分のアカウントのアドレスを誰かのアドレスに変え、
     * 届いた人がリンクを開いてしまうと、他人のアカウントが「確認済み」になるため。だからログインしていない人が
     * 開いたときは確認済みにしない（アカウント設定から確認メールを再送できる）。
     */
    after: createAuthMiddleware(async (ctx) => {
      if (ctx.path !== "/verify-email" || typeof ctx.query?.token !== "string") return;
      const token = await verifyJWT<{ updateTo?: string; requestType?: string; userId?: string }>(ctx.query.token, ctx.context.secret);
      if (token?.requestType !== "change-email-verification" || !token.userId || !token.updateTo) return;
      const s = await getSessionFromCtx(ctx);
      if (s?.user.id !== token.userId) return;
      // 実際に切り替わったアドレスのときだけ（リンクが無効なら email は変わっていない）
      await db.update(user).set({ emailVerified: true }).where(and(eq(user.id, token.userId), eq(user.email, token.updateTo)));
    }),
  },
  plugins: [
    // 二段階認証（認証アプリの6桁コード + バックアップコード）。運営は必須（guards.ts#needsTwoFactorSetup）。
    // 秘密鍵とバックアップコードは BETTER_AUTH_SECRET で暗号化して two_factor に保存される
    twoFactor({ issuer: siteConfig.name }),
    nextCookies(), // must stay last: it forwards Set-Cookie from the plugins above
  ],
});

export type AuthSession = typeof auth.$Infer.Session;
