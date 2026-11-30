/** E/B seam: fail closed if another tab owns the save or the browser lacks Web Locks. */
export async function acquireSaveLock(
  name = 'bjtu-treasure-hunt:a-framework',
): Promise<(() => void) | null> {
  if (!navigator.locks) {
    throw new Error(
      '当前浏览器缺少 Web Locks，无法安全地独占账号存档。请在 Android 微信中点右上角「…」并选择「在浏览器打开」，或复制链接到 Chrome；请使用 HTTPS。',
    );
  }
  return new Promise((resolve, reject) => {
    void navigator.locks
      .request(name, { ifAvailable: true }, async (lock) => {
        if (!lock) {
          resolve(null);
          return;
        }
        await new Promise<void>((release) => {
          resolve(release);
        });
      })
      .catch(reject);
  });
}
