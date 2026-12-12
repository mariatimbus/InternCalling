import type { NextConfig } from "next";
import path from "node:path";
import { publicAuthConfig } from "./src/lib/auth/config";
import { AVATAR_HOSTS } from "./src/lib/account-avatar";

// Reject privileged credentials before Next.js can inline public environment variables.
publicAuthConfig(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);

const nextConfig: NextConfig = {
  // Shared, non-secret discovery JSON lives in database/seeds; do not duplicate it.
  turbopack: { root: path.resolve(__dirname, "../..") },
  // Profile pictures from Google and LinkedIn sign-in (user_metadata), shown by AccountAvatar. There is no CSP to extend.
  images: { remotePatterns: AVATAR_HOSTS.map((hostname) => ({ protocol: "https" as const, hostname, pathname: "/**" })) },
};

export default nextConfig;
