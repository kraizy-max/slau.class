import { ArrowLeft, MessageSquarePlus, Search, Send } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import type { Contact, Conversation, MessageView } from '../../../shared/types';
import { useLive } from '../../context/LiveContext';
import { useSignedIn } from '../../context/SessionContext';
import { useToast } from '../../context/ToastContext';
import { api, errorMessage } from '../../lib/api';
import { useApiData } from '../../lib/useApiData';
import { inputClass, primaryButton, secondaryButton } from '../ui';
import { UserAvatar } from '../UserAvatar';

export interface ComposeIntent {
  /** Open a conversation with this person (or the first administrator, for "admin"). */
  to: string | 'admin';
  draft: string;
}

export function MessagesPanel({ intent, onIntentUsed }: { intent?: ComposeIntent | null; onIntentUsed?: () => void }) {
  const live = useLive();
  const conversations = useApiData<{ conversations: Conversation[] }>('/messages/conversations');
  const contacts = useApiData<{ contacts: Contact[] }>('/messages/contacts');
  const [active, setActive] = useState<Contact | null>(null);
  const [picking, setPicking] = useState(false);
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (!intent || !contacts.data) return;
    const target =
      intent.to === 'admin' ? contacts.data.contacts.find((c) => c.role === 'admin') : contacts.data.contacts.find((c) => c.id === intent.to);
    if (target) {
      setActive(target);
      setDraft(intent.draft);
    }
    onIntentUsed?.();
  }, [intent, contacts.data, onIntentUsed]);

  useEffect(
    () =>
      live.subscribe((event) => {
        if (event.kind === 'message') void conversations.reload();
      }),
    [live, conversations]
  );

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">Messages</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">Private conversations. New messages arrive instantly while the portal is open.</p>
        </div>
        <button type="button" onClick={() => setPicking(true)} className={primaryButton}>
          <MessageSquarePlus className="w-4 h-4" /> New message
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[60vh]">
        <aside className={`lg:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden ${active || picking ? 'hidden lg:block' : ''}`}>
          {picking ? (
            <ContactPicker
              contacts={contacts.data?.contacts ?? []}
              onPick={(c) => {
                setActive(c);
                setPicking(false);
              }}
              onCancel={() => setPicking(false)}
            />
          ) : (conversations.data?.conversations.length ?? 0) === 0 ? (
            <p className="p-6 text-xs text-slate-500 text-center">No conversations yet. Use “New message” to start one.</p>
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[70vh] overflow-y-auto">
              {conversations.data!.conversations.map((cv) => (
                <li key={cv.contact.id}>
                  <button
                    type="button"
                    onClick={() => setActive(cv.contact)}
                    className={`w-full text-left px-4 py-3 hover:bg-slate-50 dark:hover:bg-slate-800/60 ${active?.id === cv.contact.id ? 'bg-rose-50/60 dark:bg-rose-950/20' : ''}`}
                  >
                    <div className="flex items-center gap-3">
                      <UserAvatar userId={cv.contact.id} name={cv.contact.displayName} size="lg" />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-slate-900 dark:text-white truncate">{cv.contact.displayName}</span>
                          {cv.unread > 0 && <span className="text-[10px] font-bold font-inter px-1.5 py-0.5 rounded-full bg-[#9E0B1E] text-white">{cv.unread}</span>}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate">{cv.contact.detail}</div>
                        {cv.lastMessage && <div className="text-xs text-slate-600 dark:text-slate-400 truncate mt-0.5">{cv.lastMessage.body}</div>}
                      </div>
                    </div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </aside>
        <div className={`lg:col-span-8 ${!active ? 'hidden lg:block' : ''}`}>
          {active ? (
            <Thread
              key={active.id}
              contact={active}
              initialDraft={draft}
              onBack={() => setActive(null)}
              onSent={() => {
                setDraft('');
                void conversations.reload();
              }}
              onRead={() => void conversations.reload()}
            />
          ) : (
            <div className="h-full min-h-[40vh] flex items-center justify-center rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 text-sm text-slate-500">
              Choose a conversation.
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function ContactPicker({ contacts, onPick, onCancel }: { contacts: Contact[]; onPick: (c: Contact) => void; onCancel: () => void }) {
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return needle ? contacts.filter((c) => `${c.displayName} ${c.detail}`.toLowerCase().includes(needle)) : contacts;
  }, [contacts, q]);
  return (
    <div className="flex flex-col h-full">
      <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search people" aria-label="Search people" className={`${inputClass} pl-9`} />
        </div>
        <button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto max-h-[60vh]">
        {list.length === 0 && <li className="p-4 text-xs text-slate-500">No one found.</li>}
        {list.map((c) => (
          <li key={c.id}>
            <button type="button" onClick={() => onPick(c)} className="w-full text-left px-4 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60">
              <div className="flex items-center gap-3">
                <UserAvatar userId={c.id} name={c.displayName} size="md" />
                <div className="min-w-0">
                  <div className="text-sm font-medium text-slate-900 dark:text-white truncate">{c.displayName}</div>
                  <div className="text-[11px] text-slate-500 truncate">{c.detail}</div>
                </div>
              </div>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Thread({
  contact,
  initialDraft,
  onBack,
  onSent,
  onRead,
}: {
  contact: Contact;
  initialDraft: string;
  onBack: () => void;
  onSent: () => void;
  onRead: () => void;
}) {
  const { user } = useSignedIn();
  const live = useLive();
  const toast = useToast();
  const [messages, setMessages] = useState<MessageView[]>([]);
  const [text, setText] = useState(initialDraft);
  const [sending, setSending] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get<{ messages: MessageView[] }>(`/messages/with/${contact.id}`);
      setMessages(res.messages);
      onRead();
    } catch (err) {
      toast({ title: 'Could not load messages', message: errorMessage(err), tone: 'warning' });
    }
  }, [contact.id, onRead, toast]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(
    () =>
      live.subscribe((event) => {
        if (event.kind !== 'message') return;
        const m = event.message;
        const inThread = (m.senderId === contact.id && m.recipientId === user.id) || (m.senderId === user.id && m.recipientId === contact.id);
        if (!inThread) return;
        setMessages((list) => (list.some((x) => x.id === m.id) ? list : [...list, m]));
        // Mark it read on the server when it arrives in the open thread.
        if (m.senderId === contact.id) void load();
      }),
    [live, contact.id, user.id, load]
  );

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    setSending(true);
    try {
      const res = await api.post<{ message: MessageView }>('/messages', { recipientId: contact.id, body: text });
      setMessages((list) => (list.some((x) => x.id === res.message.id) ? list : [...list, res.message]));
      setText('');
      onSent();
    } catch (err) {
      toast({ title: 'Message not sent', message: errorMessage(err), tone: 'warning' });
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="flex flex-col h-full min-h-[60vh] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back to conversations" className="lg:hidden p-1 text-slate-500">
          <ArrowLeft className="w-4 h-4" />
        </button>
        <UserAvatar userId={contact.id} name={contact.displayName} size="lg" />
        <div className="min-w-0">
          <div className="text-sm font-semibold text-slate-900 dark:text-white truncate">{contact.displayName}</div>
          <div className="text-[11px] text-slate-500 truncate">{contact.detail}</div>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-4 space-y-2 max-h-[55vh]">
        {messages.length === 0 && <p className="text-xs text-slate-500 text-center py-8">No messages yet. Say hello.</p>}
        {messages.map((m) => {
          const mine = m.senderId === user.id;
          return (
            <div key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-2xl px-3.5 py-2 text-sm whitespace-pre-wrap ${mine ? 'bg-[#9E0B1E] text-white rounded-br-sm' : 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-slate-100 rounded-bl-sm'}`}>
                {m.body}
                <div className={`text-[10px] mt-1 font-inter ${mine ? 'text-white/70' : 'text-slate-500'}`}>
                  {new Date(m.createdAt).toLocaleString('en-UG', { dateStyle: 'short', timeStyle: 'short', hour12: true })}
                  {mine && m.readAt ? ' · Read' : ''}
                </div>
              </div>
            </div>
          );
        })}
        <div ref={bottom} />
      </div>
      <form onSubmit={send} className="p-3 border-t border-slate-200 dark:border-slate-800 flex gap-2 items-end">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              (e.currentTarget.form as HTMLFormElement).requestSubmit();
            }
          }}
          rows={2}
          maxLength={4000}
          placeholder="Write a message (Enter to send, Shift+Enter for a new line)"
          aria-label="Message"
          className={`${inputClass} resize-none`}
        />
        <button type="submit" disabled={sending || !text.trim()} className={primaryButton} aria-label="Send">
          <Send className="w-4 h-4" />
        </button>
      </form>
    </div>
  );
}
