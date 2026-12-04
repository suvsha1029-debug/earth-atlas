async function image(url, signal) {
    const response = await fetch(url, { signal });
    if (!response.ok) throw Error(response.statusText);
    return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
}
export async function paintTiles(jobs, draw) {
    const signal = AbortSignal.timeout(20000);
    let completed = 0;
    await Promise.all(
        Array.from({ length: Math.min(4, jobs.length) }, async () => {
            while (jobs.length && !signal.aborted) {
                const job = jobs.pop();
                try {
                    const bitmap = await image(job.url, signal);
                    try {
                        draw(job, bitmap);
                        completed++;
                    } finally {
                        bitmap.close();
                    }
                } catch {
                    /* Unavailable tiles keep the underlying map or neutral shading. */
                }
            }
        }),
    );
    return completed;
}
