import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import Playground from './Playground';

const originalFetch = global.fetch;
const originalWebSocket = global.WebSocket;

beforeEach(() => {
  localStorage.clear();
  global.fetch = jest.fn();
  jest.spyOn(window, 'alert').mockImplementation(() => {});
  jest.spyOn(console, 'log').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => {
  global.fetch = originalFetch;
  global.WebSocket = originalWebSocket;
  jest.restoreAllMocks();
});

test('does not request tasks without an API key', () => {
  render(<Playground />);
  expect(window.alert).toHaveBeenCalledWith('Please set the key first!');
  expect(global.fetch).not.toHaveBeenCalled();
});

test('loads Python stateful tasks with metadata filters and clears spinner on WS error', async () => {
  localStorage.setItem('api_key', 'example-key');
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      backends: [{ id: 'python', wsPath: '/ws', sources: [{ id: 'sample', label: 'AWS Sample Pack' }] }],
      defaultBackend: 'python',
      defaultSource: 'sample',
    }),
  });

  let callCount = 0;
  class FakeWebSocket {
    constructor() {
      callCount++;
      this._idx = callCount;
      setTimeout(() => this.onopen?.(), 0);
    }
    send(raw) {
      const frame = JSON.parse(raw);
      if (this._idx === 1) {
        setTimeout(() => {
          this.onmessage?.({
            data: JSON.stringify({
              type: 'game_status',
              request_id: frame.requestId,
              data: {
                status: 'TASK_LIST',
                tasks: [
                  {
                    name: '001_sqs_queue_basic',
                    task_id: '001_sqs_queue_basic',
                    title: 'Create SQS Queue',
                    category: 'Messaging & Event-Driven',
                    task_type: 'create',
                    difficulty: 'beginner',
                    estimated_minutes: 10,
                    services: ['sqs'],
                    instruction: 'Create queue',
                  },
                ],
              },
            }),
          });
        }, 0);
      } else {
        setTimeout(() => this.onerror?.(new Error('WS error')), 0);
      }
    }
    close() {}
  }
  global.WebSocket = FakeWebSocket;

  render(<Playground wsUrl="wss://example.com/ws" />);
  const toggle = await screen.findByRole('button', { name: 'Select a Task' });
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  fireEvent.click(toggle);
  fireEvent.click(await screen.findByText('Create SQS Queue'));
  expect((await screen.findAllByText('Messaging & Event-Driven')).length).toBeGreaterThanOrEqual(2);
  fireEvent.click(screen.getByRole('button', { name: 'Test' }));
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  expect(await screen.findByText('Stateful WebSocket error.')).toBeInTheDocument();
});

test('renders copyable AWS resource chips and task-only font size controls', async () => {
  localStorage.setItem('api_key', 'example-key');
  const writeText = jest.fn().mockResolvedValue(undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  global.fetch.mockResolvedValueOnce({
    ok: true,
    json: async () => ({
      backends: [{ id: 'python', wsPath: '/ws', sources: [{ id: 'sample', label: 'AWS Sample Pack' }] }],
      defaultBackend: 'python',
      defaultSource: 'sample',
    }),
  });
  class FakeWebSocket {
    constructor() { setTimeout(() => this.onopen?.(), 0); }
    send(raw) {
      const frame = JSON.parse(raw);
      setTimeout(() => {
        this.onmessage?.({
          data: JSON.stringify({
            type: 'game_status',
            request_id: frame.requestId,
            data: {
              status: 'TASK_LIST',
              tasks: [
                {
                  name: '104_secretsmanager_beginner',
                  task_id: '104_secretsmanager_beginner',
                  title: 'Secrets Manager Challenge',
                  instruction: 'Create secret `aws-game-demo-965-408` and set `SECRET_NAME`.',
                },
              ],
            },
          }),
        });
      }, 0);
    }
    close() {}
  }
  global.WebSocket = FakeWebSocket;

  const { container } = render(<Playground wsUrl="wss://example.com/ws" />);
  const toggle = await screen.findByRole('button', { name: 'Select a Task' });
  await waitFor(() => expect(screen.queryByRole('status')).not.toBeInTheDocument());
  fireEvent.click(toggle);
  fireEvent.click(await screen.findByText('Secrets Manager Challenge'));

  const copyBtn = await screen.findByRole('button', { name: 'Copy aws-game-demo-965-408' });
  fireEvent.click(copyBtn);
  await waitFor(() => expect(writeText).toHaveBeenCalledWith('aws-game-demo-965-408'));

  const incBtn = screen.getByRole('button', { name: 'Increase task text size' });
  fireEvent.click(incBtn);
  expect(screen.getByText('113%')).toBeInTheDocument();
  expect(localStorage.getItem('aws-warrior:v2:task-font-size')).toBe('18');
  expect(container.querySelector('.task-markdown').style.getPropertyValue('--task-font-size')).toBe('18px');
});
