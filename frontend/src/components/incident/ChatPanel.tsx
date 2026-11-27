import { useState, type ChangeEvent } from 'react';
import type {
  IncidentMessage,
  IncidentSnapshot,
  MessageScope,
  Participant,
} from '@cockpit/protocol';
import type { MapSelection } from '../../store/incident.store';
import { formatTime } from '../../utils/freshness';

const MAX_ATTACHMENT_BYTES = 1024 * 1024;

function scopeLabel(message: IncidentMessage, participants: Participant[]): string {
  if (message.scope === 'all') return 'Everyone';
  const names = message.recipients
    .map((id) => participants.find((p) => p.id === id)?.name ?? 'Unknown')
    .join(', ');
  return `${message.scope === 'direct' ? 'To' : 'Group'}: ${names}`;
}

export function ChatPanel({
  snapshot,
  identity,
  review,
  selection,
  onSend,
  onAck,
}: {
  snapshot: IncidentSnapshot;
  identity: { participantId: string; name: string } | null;
  review: boolean;
  selection: MapSelection | null;
  onSend: (payload: {
    text: string;
    scope: MessageScope;
    recipients: string[];
    priority: 'routine' | 'urgent';
    context?: IncidentMessage['context'];
    attachment?: IncidentMessage['attachment'];
  }) => void;
  onAck: (messageId: string) => void;
}) {
  const [text, setText] = useState('');
  const [scope, setScope] = useState<MessageScope>('all');
  const [recipients, setRecipients] = useState<string[]>([]);
  const [priority, setPriority] = useState<'routine' | 'urgent'>('routine');
  const [attachContext, setAttachContext] = useState(true);
  const [attachment, setAttachment] = useState<IncidentMessage['attachment']>();
  const [attachmentError, setAttachmentError] = useState<string | null>(null);

  const me = identity?.participantId;
  const messages = snapshot.messages.filter((m) => {
    if (!me) return true;
    return m.scope === 'all' || m.actorId === me || m.recipients.includes(me);
  });
  const visible = [...messages].reverse();

  const context = attachContext && selection ? buildContext(selection, snapshot) : undefined;

  const clearAttachment = () => {
    setAttachment(undefined);
    setAttachmentError(null);
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setAttachment(undefined);
      setAttachmentError('File too large — maximum 1 MB.');
      return;
    }
    if (file.type && !file.type.startsWith('image/')) {
      setAttachment(undefined);
      setAttachmentError('Only image files can be attached.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachment({ name: file.name, type: file.type || 'image/*', dataUrl: String(reader.result ?? '') });
      setAttachmentError(null);
    };
    reader.onerror = () => setAttachmentError('Could not read that image. Try another file.');
    reader.readAsDataURL(file);
  };

  const send = (override?: string) => {
    const value = (override ?? text).trim();
    if (!value) return;
    onSend({ text: value, scope, recipients, priority, context, ...(attachment ? { attachment } : {}) });
    setText('');
    setPriority('routine');
    clearAttachment();
  };

  const quickSend = (value: string) => {
    onSend({ text: value, scope: 'all', recipients: [], priority: 'urgent', context, ...(attachment ? { attachment } : {}) });
    clearAttachment();
  };

  return (
    <section className="side-panel chat-panel" data-testid="chat-panel">
      <div className="side-panel-head">
        <div>
          <span className="eyebrow">Coordinate</span>
          <h3> incident channel</h3>
        </div>
        <span className="count-badge">{messages.length}</span>
      </div>

      {!review && (
        <div className="quick-actions" aria-label="Urgent broadcasts">
          {['PULL BACK', 'HOLD POSITION', 'GAS VENT'].map((label) => (
            <button key={label} type="button" className="quick-action" onClick={() => quickSend(label)}>
              {label}
            </button>
          ))}
        </div>
      )}

      <div className="message-list" data-testid="message-list">
        {visible.length === 0 && (
          <div className="empty-state">
            <span>No messages yet</span>
            <small>Use a quick alert above or write below.</small>
          </div>
        )}
        {visible.map((message) => {
          const actor = snapshot.participants.find((p) => p.id === message.actorId);
          const mine = !!me && message.actorId === me;
          const acknowledged = !!me && message.acknowledgedBy.includes(me);
          return (
            <article
              key={message.id}
              className={`message ${message.priority === 'urgent' ? 'message-urgent' : ''} ${mine ? 'message-mine' : ''}`}
              data-message-id={message.id}
              data-actor-id={message.actorId}
            >
              <div className="message-meta">
                <span className="message-actor" style={{ color: actor?.color }}>
                  {actor?.name ?? 'Former participant'}
                </span>
                <span>{formatTime(message.at)}</span>
              </div>
              <div className="message-scope">{scopeLabel(message, snapshot.participants)}</div>
              <p>{message.text}</p>
              {message.attachment && (
                <div className="message-attachment-wrap">
                  {message.attachment.type.startsWith('image/') ? (
                    <img
                      src={message.attachment.dataUrl}
                      alt={message.attachment.name}
                      className="message-attachment"
                      data-testid="message-attachment"
                    />
                  ) : (
                    <a
                      href={message.attachment.dataUrl}
                      download={message.attachment.name}
                      className="message-attachment-link"
                      aria-label={message.attachment.name}
                      data-testid="message-attachment"
                    >
                      {message.attachment.name}
                    </a>
                  )}
                  <small>{message.attachment.name}</small>
                </div>
              )}
              {message.context && (
                <div className="message-context">📍 {message.context.label}</div>
              )}
              {message.priority === 'urgent' && !review && !mine && (
                <button
                  type="button"
                  className={`ack-button ${acknowledged ? 'ack-done' : ''}`}
                  onClick={() => onAck(message.id)}
                  disabled={acknowledged}
                >
                  {acknowledged ? 'Received' : 'Acknowledge receipt'}
                </button>
              )}
            </article>
          );
        })}
      </div>

      {!review && (
        <div className="composer">
          <div className="composer-row">
            <select value={scope} onChange={(e) => setScope(e.target.value as MessageScope)} aria-label="Message audience">
              <option value="all">Everyone</option>
              <option value="direct">One person</option>
              <option value="group">Group</option>
            </select>
            <button
              type="button"
              className={`priority-toggle ${priority === 'urgent' ? 'urgent' : ''}`}
              onClick={() => setPriority((p) => (p === 'urgent' ? 'routine' : 'urgent'))}
              aria-pressed={priority === 'urgent'}
            >
              {priority === 'urgent' ? 'URGENT' : 'Routine'}
            </button>
          </div>
          {scope !== 'all' && (
            <div className="recipient-list">
              {snapshot.participants
                .filter((p) => p.id !== me && p.status !== 'left')
                .map((p) => (
                  <label key={p.id}>
                    <input
                      type="checkbox"
                      checked={recipients.includes(p.id)}
                      onChange={(e) =>
                        setRecipients((prev) =>
                          e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                        )
                      }
                    />
                    {p.name}
                  </label>
                ))}
            </div>
          )}
          {context && (
            <label className="context-toggle">
              <input type="checkbox" checked={attachContext} onChange={(e) => setAttachContext(e.target.checked)} />
              Attach “{context.label}”
            </label>
          )}
          <div className="attachment-row">
            <label htmlFor="observation-file">Field observation image</label>
            <input
              id="observation-file"
              type="file"
              accept="image/*"
              aria-label="observation-file"
              data-testid="observation-file"
              onChange={handleFile}
            />
          </div>
          {attachment && (
            <div className="attachment-selected" data-testid="attachment-name">📎 {attachment.name}</div>
          )}
          {attachmentError && (
            <div className="attachment-error" role="alert" data-testid="attachment-error">{attachmentError}</div>
          )}
          <div className="composer-row">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  send();
                }
              }}
              placeholder="Short, clear message…"
              aria-label="Message"
            />
            <button type="button" className="send-button" onClick={() => send()} disabled={!text.trim()}>
              Send
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function buildContext(selection: MapSelection, snapshot: IncidentSnapshot): IncidentMessage['context'] {
  if (selection.kind === 'drone') return { kind: 'drone', id: selection.id, label: `Drone ${selection.id}` };
  if (selection.kind === 'participant') {
    const person = snapshot.participants.find((p) => p.id === selection.id);
    return { kind: 'participant', id: selection.id, label: person?.name ?? 'Participant' };
  }
  const marker = snapshot.markers.find((m) => m.id === selection.id);
  return { kind: 'marker', id: selection.id, label: marker?.label ?? 'Map marker' };
}
