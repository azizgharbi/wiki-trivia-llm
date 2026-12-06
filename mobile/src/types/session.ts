export type ModelState =
  | { status: 'preparing' }
  | { status: 'loading' }
  | { status: 'ready' }
  | { status: 'error'; message: string };
