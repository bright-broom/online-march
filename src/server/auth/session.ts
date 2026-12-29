import "server-only";
import { headers } from "next/headers";
import { cache } from "react";
import { isDemoEmail } from "@/config/demo";
import type { UserRole } from "@/db/schema";
import { features } from "@/lib/env";
import { auth } from "./auth";

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  image: string | null;
  role: UserRole;
  twoFactorEnabled: boolean;
};

/**
 * Reads the session cookie (request-time API → callers must render inside <Suspense>).
 * Deduped per request via React cache().
 */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const s = await auth.api.getSession({ headers: await headers() });
  if (!s) return null;
  const u = s.user as typeof s.user & { role?: UserRole; twoFactorEnabled?: boolean | null; suspendedAt?: Date | null };
  // 利用停止中（#21）。セッションは停止の操作で消しているが、万一残っていてもログインしていない扱いにする
  if (u.suspendedAt) return null;
  // デモモードを切ったら、切る前にログインしていたデモアカウントのセッションも無効にする（新しいログインは auth.ts が拒否する）
  if (!features.demo && isDemoEmail(u.email)) return null;
  return { id: u.id, name: u.name, email: u.email, image: u.image ?? null, role: u.role ?? "customer", twoFactorEnabled: Boolean(u.twoFactorEnabled) };
});
