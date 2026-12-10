/** A centered note over the File tab's body: loading, errors, files that cannot be shown. */
export function Message({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-8 text-center">
      <p className="font-medium">{title}</p>
      {children && <div className="max-w-md text-[0.78125rem] text-muted-foreground select-text">{children}</div>}
    </div>
  );
}
