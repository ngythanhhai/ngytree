import { useRepos } from "@/entities/repo";
import { errorMessage, pickFolder } from "@/shared/api";
import { toast } from "@/shared/lib";

/** Asks for a folder and opens it as a repo tab. */
export async function openRepoFolder(): Promise<void> {
  try {
    const path = await pickFolder();
    if (path) useRepos.getState().add(path);
  } catch (e) {
    toast.error(`Could not open the folder: ${errorMessage(e)}`);
  }
}
