// Bound optional reads independently; never convert a timeout to an empty success.
export async function queryDeadline(loader, ms = 8000) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(loader),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("Source request timed out; retry.")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
