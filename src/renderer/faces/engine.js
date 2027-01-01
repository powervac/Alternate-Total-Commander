'use strict';
// The hidden page that looks at the photos (src/main/faces.js opens it while the map of the faces is updated): every worker asks for one photo after the other.
(async () => {
  const { pack, workers } = await api.facesJob({ start: true });
  for (let i = 0; i < workers; i++) {
    const w = new Worker('worker.mjs', { type: 'module' });
    w.onerror = (e) => api.facesJob({ failed: e.message || 'The worker could not start.' });
    w.onmessage = async ({ data }) => {
      if (data.failed) { api.facesJob({ failed: data.failed }); return; }
      const job = await api.facesJob(data.ready ? {} : { done: data });
      if (job) w.postMessage(job, job.bytes ? [job.bytes.buffer] : [job.raw.buffer]);
    };
    w.postMessage({ start: pack });
  }
})();
