export interface AuthState { email?: string; error?: { message: string; field?: "email" | "password" }; sent?: "link" | "confirm" }
/** Accepting an invite while signed in. It only comes back with something when it did not work. */
export interface JoinState { error?: string }
