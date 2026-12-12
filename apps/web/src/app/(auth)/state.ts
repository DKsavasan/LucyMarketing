export interface AuthState { email?: string; error?: { message: string; field?: "email" | "password" }; sent?: "link" | "confirm" }
