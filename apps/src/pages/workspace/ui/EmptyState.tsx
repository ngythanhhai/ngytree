import { FolderOpenIcon } from "lucide-react";
import { openRepoFolder } from "@/features/repo-bar";
import { Button } from "@/shared/ui/button";

export function EmptyState() {
  return (
    <div className="grid flex-1 place-items-center">
      <div className="flex max-w-sm flex-col items-center gap-5 text-center">
        <h1 className="font-mono text-2xl font-medium tracking-tight">NgyTree</h1>
        <p className="text-muted-foreground">
          Open a repo folder to browse its files and run terminals in it. Open as many repos as you like; each keeps its own terminals.
        </p>
        <Button size="lg" onClick={() => void openRepoFolder()}>
          <FolderOpenIcon /> Open folder
        </Button>
        <p className="text-[0.75rem] text-dim">or press ⌘O</p>
      </div>
    </div>
  );
}
