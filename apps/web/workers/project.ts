import { decodeProject, encodeProject } from '../project/codec';
import type { ProjectRequest, ProjectResponse } from '../project/worker';

// The endpoint has no UI/session ownership. The main thread publishes one fully validated result only.
self.onmessage = async (event: MessageEvent<ProjectRequest>) => {
  const send = (response: ProjectResponse) => self.postMessage(response);
  try {
    if (event.data.kind === 'save') {
      const bytes = await encodeProject(event.data.snapshot);
      self.postMessage({ kind: 'saved', bytes }, { transfer: [bytes.buffer] });
    } else send({ kind: 'opened', snapshot: await decodeProject(event.data.bytes) });
  } catch (error) {
    send({
      kind: 'error',
      message: error instanceof Error ? error.message : 'Project operation failed.',
    });
  }
};
