(function attachCreateTicketState(global) {
  function createStore() {
    const activeJobs = new Map();
    const lastResults = new Map();
    let counter = 0;

    function nextJobId() {
      counter += 1;
      return `job-${Date.now()}-${counter}`;
    }

    return {
      beginJob(key) {
        const active = activeJobs.get(key);
        if (active) {
          return { started: false, jobId: active.jobId, job: active };
        }

        const job = {
          jobId: nextJobId(),
          key,
          status: 'running',
          startedAt: Date.now(),
        };
        activeJobs.set(key, job);
        return { started: true, jobId: job.jobId, job };
      },
      finishJob(key, result) {
        const active = activeJobs.get(key);
        if (!active) return null;
        activeJobs.delete(key);
        const finished = { ...result, jobId: active.jobId };
        lastResults.set(key, finished);
        return finished;
      },
      failJob(key, error) {
        const active = activeJobs.get(key);
        if (!active) return null;
        activeJobs.delete(key);
        const failed = {
          status: 'error',
          error,
          jobId: active.jobId,
        };
        lastResults.set(key, failed);
        return failed;
      },
      getJob(key) {
        return activeJobs.get(key) || null;
      },
      getActiveJob(key) {
        return activeJobs.get(key) || null;
      },
      getLastResult(key) {
        return lastResults.get(key) || null;
      },
    };
  }

  global.CreateTicketState = {
    createStore,
  };
})(typeof globalThis !== 'undefined' ? globalThis : self);
