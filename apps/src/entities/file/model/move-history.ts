/** A move made from the file tree: `to` is where `from` went. */
export interface MoveRecord {
  from: string;
  to: string;
}

/** How many moves a repo remembers for undo. */
export const MAX_MOVES = 50;

const stacks = new Map<string, MoveRecord[]>();

/** Remembers a move of repo `root`, so it can be undone. */
export function recordMove(root: string, move: MoveRecord): void {
  const stack = stacks.get(root) ?? [];
  stack.push(move);
  if (stack.length > MAX_MOVES) stack.shift();
  stacks.set(root, stack);
}

/** The move an undo would take back, or undefined when there is none. */
export const lastMove = (root: string): MoveRecord | undefined => {
  const stack = stacks.get(root);
  return stack?.[stack.length - 1];
};

/** Takes the latest move off the history and returns it. */
export const takeLastMove = (root: string): MoveRecord | undefined => stacks.get(root)?.pop();

export const forgetMoves = (root: string): void => void stacks.delete(root);
