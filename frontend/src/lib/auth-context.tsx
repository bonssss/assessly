import React, { createContext, useContext, useState, useEffect, type ReactNode } from "react";
import { toast } from "sonner";
import { api, authStorage, type ApiUser } from "./api";
import { SESSION_ENDED_EVENT } from "./api/client";

interface AuthContextType {
  user: ApiUser | null;
  token: string | null;
  isLoading: boolean;
  isAdmin: boolean;
  isStudent: boolean;
  login: (email: string, password: string) => Promise<ApiUser>;
  register: (
    fullName: string,
    email: string,
    password: string,
    departmentIds: string[],
  ) => Promise<ApiUser>;
  logout: () => void;
  refreshMe: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  // Empty at first, like the page the server renders; the stored login is read in the effect below
  const [user, setUser] = useState<ApiUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  const refreshMe = async () => {
    const currentToken = authStorage.getToken();
    if (!currentToken) {
      setUser(null);
      setToken(null);
      setIsLoading(false);
      return;
    }

    try {
      const data = await api.auth.getMe();
      setUser(data.user);
      setToken(currentToken);
    } catch (err) {
      // A rejected login (401) is handled by the listener below, and a 403 means the account is
      // suspended. Anything else, such as a lost connection, says nothing about the login.
      if ((err as { status?: number }).status === 403) logout();
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const onSessionEnded = () => {
      setUser(null);
      setToken(null);
      toast.error("Your session has ended. Please log in again.", { id: "session-ended" });
    };
    window.addEventListener(SESSION_ENDED_EVENT, onSessionEnded);
    setUser(authStorage.getUser());
    setToken(authStorage.getToken());
    refreshMe();
    return () => window.removeEventListener(SESSION_ENDED_EVENT, onSessionEnded);
  }, []);

  const login = async (email: string, password: string): Promise<ApiUser> => {
    const res = await api.auth.login({ email, password });
    setUser(res.user);
    setToken(res.token);
    return res.user;
  };

  const register = async (
    fullName: string,
    email: string,
    password: string,
    departmentIds: string[],
  ): Promise<ApiUser> => {
    const res = await api.auth.register({ fullName, email, password, departmentIds });
    setUser(res.user);
    setToken(res.token);
    return res.user;
  };

  const logout = () => {
    api.auth.logout();
    setUser(null);
    setToken(null);
  };

  const isAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN";
  const isStudent = user?.role === "STUDENT";

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isAdmin,
        isStudent,
        login,
        register,
        logout,
        refreshMe,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
