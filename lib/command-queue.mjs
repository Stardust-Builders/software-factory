import {getVercelOidcToken} from '@vercel/functions/oidc';

// Keep the same topic and region across deployments so the runner can finish older commands.
const topic = 'https://iad1.vercel-queue.com/api/v3/topic/dashboard-commands';
const consumer = topic + '/consumer/factory-runner';

async function queueRequest(method, url, headers = {}, body) {
  const token = await getVercelOidcToken();
  const response = await fetch(url, {
    method,
    headers: {...headers, Authorization: 'Bearer ' + token},
    body,
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Factory queue ' + method + ' returned HTTP ' + response.status);
  return response;
}

export async function enqueueCommand(command) {
  await queueRequest('POST', topic, {
    'Content-Type': 'application/json',
    'Vqs-Idempotency-Key': command.id,
    'Vqs-Retention-Seconds': '604800'
  }, JSON.stringify(command));
}

export async function receiveCommands() {
  const response = await queueRequest('POST', consumer, {
    Accept: 'application/x-ndjson',
    'Vqs-Max-Messages': '10',
    'Vqs-Visibility-Timeout-Seconds': '300'
  });
  if (response.status === 204) return [];
  const lines = (await response.text()).trim().split('\n');
  const commands = [];
  for (const line of lines) {
    if (!line.trim()) continue;
    try {
      const {body, receiptHandle} = JSON.parse(line);
      const command = JSON.parse(Buffer.from(body, 'base64').toString('utf8'));
      if (typeof command?.id !== 'string' || typeof command.createdAt !== 'string' ||
          typeof command.action !== 'string' || typeof receiptHandle !== 'string') {
        throw new Error('Invalid command envelope');
      }
      commands.push({...command, receiptHandle});
    } catch {
      console.error('Factory queue skipped an unreadable command envelope');
    }
  }
  return commands.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

export async function acknowledgeCommand(receiptHandle) {
  await queueRequest('DELETE', consumer + '/lease/' + encodeURIComponent(receiptHandle));
}
