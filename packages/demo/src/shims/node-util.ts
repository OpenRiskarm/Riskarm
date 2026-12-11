// ブラウザに node:util がないので、サーバーが使う promisify だけを用意する
export function promisify<T>(fn: (...args: never[]) => void) {
  return (...args: unknown[]) =>
    new Promise<T>((resolve, reject) => {
      (fn as (...a: unknown[]) => void)(...args, (error: Error | null, value: T) =>
        error ? reject(error) : resolve(value),
      );
    });
}
