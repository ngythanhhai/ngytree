import { call } from "@/shared/api";
import type { GitStatus } from "../model/types";

export const gitStatus = (root: string) => call<GitStatus>("git_status", { root });
