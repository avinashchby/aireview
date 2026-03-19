import { something } from 'nonexistent-package';

// @ts-nocheck
function handler(req: any, res: any): any {
  const data: any = req.body;
  const value = data as any;

  if (data == null) {
    return;
  }

  // @ts-ignore
  const count = getCount();
  if (count) {  // implicit boolean coercion of numeric
    process.exit(1);
  }
}

export function stub(): string {
  return undefined as any;
}
