// Hisab has NO user accounts (the requirements ask for no login). This module
// keeps the same tiny surface the rest of the app expects, but nobody can ever
// be signed in and every login attempt is refused.
import { TRPCError } from "@trpc/server";
import type { SessionUser } from "../../shared/types";

export interface AuthProvider {
  getSession(c?: unknown): Promise<SessionUser | null>;
  login(c?: unknown, email?: string, password?: string): Promise<SessionUser>;
  logout(c?: unknown): Promise<void>;
}

const NO_ACCOUNTS_MESSAGE = "This app does not have user accounts.";

class NoAuthProvider implements AuthProvider {
  async getSession(): Promise<SessionUser | null> {
    return null;
  }
  async login(_c?: unknown, _email?: string, _password?: string): Promise<SessionUser> {
    throw new TRPCError({ code: "FORBIDDEN", message: NO_ACCOUNTS_MESSAGE });
  }
  async logout(_c?: unknown): Promise<void> {
    // No session exists, so there is nothing to clear.
  }
}

export class AuthError extends Error {}
export class EmailTakenError extends AuthError {}

let _provider: AuthProvider | undefined;
export function authProvider(): AuthProvider {
  _provider ??= new NoAuthProvider();
  return _provider;
}

export function accountsEnabled(): boolean {
  return false;
}

export async function registerLocalUser(_email?: string, _password?: string, _name?: string): Promise<SessionUser> {
  throw new TRPCError({ code: "FORBIDDEN", message: NO_ACCOUNTS_MESSAGE });
}
