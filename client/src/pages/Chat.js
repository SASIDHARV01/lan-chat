import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { io } from 'socket.io-client';
import { motion, useReducedMotion } from 'framer-motion';
import Icon from '../components/Icon';
import { useAuth } from '../context/AuthContext';
import './Chat.css';

const formatTime = timestamp => new Date(timestamp).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const formatDay = timestamp => new Date(timestamp).toLocaleDateString([], { month: 'long', day: 'numeric', year: 'numeric' });
const threadPayload = thread => thread.mode === 'room' ? { roomId: thread.id } : { conversationId: thread.id };
const isThread = (thread, data) => thread && (thread.mode === 'room' ? data.roomId === thread.id : data.conversationId === thread.id);

function mergeMessages(current, incoming) {
  const byId = new Map([...current, ...incoming].map(message => [message._id, message]));
  return [...byId.values()].sort((first, second) => Date.parse(first.createdAt) - Date.parse(second.createdAt));
}

function Avatar({ name = '?', online = false }) {
  const colors = ['lilac', 'sky', 'rose', 'mint', 'amber'];
  const palette = colors[Array.from(name).reduce((sum, char) => sum + char.codePointAt(0), 0) % colors.length];
  return <span className={`avatar ${palette}`} aria-hidden="true">
    {Array.from(name.trim())[0]?.toUpperCase() || '?'}{online && <i />}
  </span>;
}

export default function Chat({ serverURL }) {
  const { user, token, logout, apiFetch } = useAuth();
  const reduceMotion = useReducedMotion();
  const [connection, setConnection] = useState('connecting');
  const [socketEpoch, setSocketEpoch] = useState(0);
  const [tab, setTab] = useState('rooms');
  const [rooms, setRooms] = useState([]);
  const [conversations, setConversations] = useState([]);
  const [people, setPeople] = useState([]);
  const [devices, setDevices] = useState([]);
  const [networkName, setNetworkName] = useState('Local network');
  const [thread, setThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [members, setMembers] = useState([]);
  const [typing, setTyping] = useState({});
  const [drafts, setDrafts] = useState({});
  const [sending, setSending] = useState({});
  const [joined, setJoined] = useState(false);
  const [loading, setLoading] = useState(false);
  const [roomsLoading, setRoomsLoading] = useState(true);
  const [historyFailed, setHistoryFailed] = useState(false);
  const [error, setError] = useState('');
  const [drawer, setDrawer] = useState(null);
  const [newRoom, setNewRoom] = useState(null);
  const [creating, setCreating] = useState(false);
  const [roomError, setRoomError] = useState('');
  const [unread, setUnread] = useState({});
  const [atBottom, setAtBottom] = useState(true);
  const socket = useRef();
  const active = useRef(null);
  const scroll = useRef();
  const peopleHeading = useRef();
  const pinned = useRef(true);
  const needsInitialScroll = useRef(false);
  const typingTimer = useRef();
  const lastTyping = useRef(0);
  const incomingTimers = useRef(new Map());
  const selection = useRef(0);
  const pending = useRef(new Set());
  const presenceRequest = useRef(0);

  const key = thread ? `${thread.mode}:${thread.id}` : '';
  const draft = drafts[key] || '';
  const peerUnavailable = thread?.mode === 'dm' && thread.peerUnavailable;
  const peerOnline = thread?.mode === 'dm' && !peerUnavailable && people.some(person => person.userId === thread.otherUserId);
  const canCompose = joined && connection === 'connected' && (thread?.mode === 'room' || peerOnline);
  const unreadCount = Object.values(unread).filter(Boolean).length;

  const refreshPeople = useCallback(async () => {
    const request = ++presenceRequest.current;
    try {
      const { users, devices = [] } = await apiFetch('/api/chat/network-users');
      if (request !== presenceRequest.current) return;
      setPeople(users);
      setDevices(devices);
    } catch (error) {
      if (request === presenceRequest.current) setError(error.message);
    }
  }, [apiFetch]);

  const refreshConversations = useCallback(async () => {
    try {
      const { conversations } = await apiFetch('/api/chat/conversations');
      setConversations(conversations);
    } catch (error) { setError(error.message); }
  }, [apiFetch]);

  const stopTyping = useCallback(() => {
    clearTimeout(typingTimer.current);
    if (lastTyping.current && active.current && socket.current?.connected) {
      socket.current.emit('typing_stop', threadPayload(active.current));
    }
    lastTyping.current = 0;
  }, []);

  const selectThread = useCallback(next => {
    selection.current++;
    setDrawer(null);
    setTab(next.mode === 'room' ? 'rooms' : 'dms');
    if (next.mode === 'dm') setUnread(previous => ({ ...previous, [next.id]: false }));
    if (active.current?.id === next.id && active.current?.mode === next.mode) return;
    stopTyping();
    active.current = next;
    pinned.current = true;
    needsInitialScroll.current = true;
    setAtBottom(true);
    setJoined(false);
    setHistoryFailed(false);
    setLoading(true);
    setError('');
    setMembers([]);
    setTyping({});
    setMessages([]);
    setThread(next);
  }, [stopTyping]);

  const openRoom = useCallback(room => selectThread({
    mode: 'room', id: room._id, name: room.name, description: room.description
  }), [selectThread]);

  const refreshRooms = useCallback(async () => {
    try {
      const { rooms } = await apiFetch('/api/chat/rooms');
      setRooms(rooms);
      if (!active.current && rooms[0]) openRoom(rooms[0]);
    } catch (error) { setError(error.message); }
    finally { setRoomsLoading(false); }
  }, [apiFetch, openRoom]);

  useEffect(() => {
    const channel = io(serverURL, { auth: { token } });
    socket.current = channel;
    const timers = incomingTimers.current;
    const onPresence = () => { refreshPeople(); refreshConversations(); };
    const clearTyping = () => {
      timers.forEach(clearTimeout);
      timers.clear();
      setTyping({});
    };
    const onTypingStopped = data => {
      if (!isThread(active.current, data)) return;
      clearTimeout(timers.get(data.userId));
      timers.delete(data.userId);
      setTyping(previous => {
        const next = { ...previous };
        delete next[data.userId];
        return next;
      });
    };

    channel.on('connect', () => {
      setConnection('connected');
      setSocketEpoch(epoch => epoch + 1);
      setError('');
      refreshRooms();
      onPresence();
      apiFetch('/api/ping').then(data => {
        if (channel.connected) setNetworkName(data.networkName || 'Local network');
      }).catch(() => {});
    });
    channel.on('disconnect', () => {
      setConnection('reconnecting');
      setJoined(false);
      setMembers([]);
      presenceRequest.current++;
      setPeople([]);
      setDevices([]);
      clearTyping();
      stopTyping();
    });
    channel.on('connect_error', error => {
      if (error.message === 'INVALID_TOKEN') return logout();
      if (error.message === 'SESSION_UNAVAILABLE') setError('Could not check your session. Reconnect to try again.');
      setConnection(channel.active ? 'reconnecting' : 'offline');
    });
    channel.on('new_message', message => {
      if (isThread(active.current, message)) setMessages(previous => mergeMessages(previous, [message]));
    });
    channel.on('new_dm', message => {
      if (isThread(active.current, message)) {
        setMessages(previous => mergeMessages(previous, [message]));
      } else if (message.senderId !== user.id) {
        setUnread(previous => ({ ...previous, [message.conversationId]: true }));
      }
    });
    channel.on('online_users', data => {
      if (isThread(active.current, data)) setMembers(data.users);
    });
    channel.on('user_typing', data => {
      if (!isThread(active.current, data) || data.userId === user.id) return;
      setTyping(previous => ({ ...previous, [data.userId]: data.name }));
      clearTimeout(timers.get(data.userId));
      timers.set(data.userId, setTimeout(() => onTypingStopped(data), 3000));
    });
    channel.on('user_stopped_typing', onTypingStopped);
    channel.on('network_presence_changed', onPresence);
    channel.on('conversation_updated', refreshConversations);
    channel.on('rooms_updated', refreshRooms);

    return () => {
      presenceRequest.current++;
      channel.removeAllListeners();
      channel.disconnect();
      clearTimeout(typingTimer.current);
      timers.forEach(clearTimeout);
      timers.clear();
    };
  }, [serverURL, token, user.id, logout, apiFetch, refreshRooms, refreshPeople, refreshConversations, stopTyping]);

  useEffect(() => {
    if (!thread || !socket.current?.connected) return;
    const controller = new AbortController();
    const room = thread.mode === 'room';
    setLoading(true);
    setHistoryFailed(false);
    setJoined(false);
    async function join() {
      try {
        const result = await socket.current.timeout(8000).emitWithAck(room ? 'join_room' : 'join_conversation', threadPayload(thread));
        if (controller.signal.aborted || active.current !== thread) return;
        if (result.error) throw new Error(result.error);
        setJoined(true);
        const history = await apiFetch(`/api/chat/${room ? 'rooms' : 'conversations'}/${thread.id}/messages`, { signal: controller.signal });
        if (!controller.signal.aborted && active.current === thread) {
          setMessages(previous => mergeMessages(history.messages, previous));
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setError(error.message);
          setHistoryFailed(true);
        }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    join();
    return () => controller.abort();
  }, [thread, socketEpoch, apiFetch]);

  useLayoutEffect(() => {
    if (!scroll.current || !pinned.current) return;
    const initial = needsInitialScroll.current || loading;
    scroll.current.scrollTo({ top: scroll.current.scrollHeight, behavior: reduceMotion || initial ? 'instant' : 'smooth' });
    if (!loading) needsInitialScroll.current = false;
  }, [messages, typing, loading, reduceMotion]);

  useEffect(() => {
    if (!drawer) return;
    function closeOnEscape(event) {
      if (event.key === 'Escape') setDrawer(null);
    }
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [drawer]);

  function openConversation(conversation) {
    selectThread({
      mode: 'dm',
      id: conversation.id,
      name: conversation.user?.name || 'Account unavailable',
      otherUserId: conversation.otherUserId || conversation.user?.id,
      peerUnavailable: !conversation.user
    });
  }

  async function openPerson(person) {
    const request = ++selection.current;
    try {
      const { conversation } = await apiFetch('/api/chat/conversations', {
        method: 'POST', body: JSON.stringify({ userId: person.userId })
      });
      refreshConversations();
      if (selection.current === request) openConversation(conversation);
    } catch (error) {
      if (selection.current === request) {
        setDrawer(null);
        setError(error.message);
      }
    }
  }

  async function submitRoom(event) {
    event.preventDefault();
    if (!newRoom?.trim() || creating) return;
    setCreating(true);
    setRoomError('');
    try {
      const { room } = await apiFetch('/api/chat/rooms', { method: 'POST', body: JSON.stringify({ name: newRoom.trim() }) });
      setRooms(previous => previous.some(item => item._id === room._id) ? previous : [...previous, room]);
      setNewRoom(null);
      openRoom(room);
    } catch (error) { setRoomError(error.message); }
    finally { setCreating(false); }
  }

  function changeDraft(value) {
    setDrafts(previous => ({ ...previous, [key]: value }));
    if (!value.trim()) return stopTyping();
    if (!socket.current?.connected || !canCompose) return;
    if (Date.now() - lastTyping.current > 750) {
      socket.current.emit('typing_start', threadPayload(thread));
      lastTyping.current = Date.now();
    }
    clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(stopTyping, 1500);
  }

  async function send(event) {
    event?.preventDefault();
    if (!socket.current?.connected || !canCompose || !draft.trim() || pending.current.has(key)) return;
    pending.current.add(key);
    setSending(previous => ({ ...previous, [key]: true }));
    setError('');
    stopTyping();
    try {
      const result = await socket.current.timeout(8000).emitWithAck(thread.mode === 'room' ? 'send_message' : 'send_dm', {
        ...threadPayload(thread), content: draft.trim()
      });
      if (result.error) throw new Error(result.error);
      if (active.current === thread) setMessages(previous => mergeMessages(previous, [result.message]));
      setDrafts(previous => previous[key] === draft ? { ...previous, [key]: '' } : previous);
    } catch (error) {
      setError(error.message === 'operation has timed out' ? 'Delivery could not be confirmed. Check the chat before resending.' : error.message);
    } finally {
      pending.current.delete(key);
      setSending(previous => ({ ...previous, [key]: false }));
    }
  }

  const title = thread?.name || 'Chat';
  const currentPeople = thread?.mode === 'room' ? members : people;
  const typingNames = Object.values(typing);
  const existingUserIds = new Set(conversations.map(item => item.user?.id));
  const connectionLabel = { connected: 'Connected', connecting: 'Connecting…', reconnecting: 'Reconnecting…', offline: 'Disconnected' }[connection];

  return (
    <div className="chat-app">
      {drawer && <button className="drawer-scrim" aria-label="Close panel" onClick={() => setDrawer(null)} />}
      <aside aria-label="Chat navigation" className={`sidebar ${drawer === 'navigation' ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <span className="brand-mark"><Icon name="wifi" size={23} /></span>
          <div><strong>LanChat</strong><span title={networkName}>{networkName}</span></div>
          <button className="icon-button drawer-close" aria-label="Close navigation" onClick={() => setDrawer(null)}><Icon name="close" /></button>
        </div>
        <div className="nav-tabs" aria-label="Chat categories">
          <button aria-pressed={tab === 'rooms'} onClick={() => setTab('rooms')}><Icon name="hash" size={16} /> Rooms</button>
          <button aria-pressed={tab === 'dms'} onClick={() => setTab('dms')}><Icon name="chat" size={16} /> Messages{unreadCount > 0 && <b>{unreadCount}</b>}</button>
        </div>
        <div className="sidebar-content">
          <motion.div key={tab} initial={reduceMotion ? false : { opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.17 }}>
            {tab === 'rooms' ? <>
              <div className="section-title"><h2>Rooms</h2><button className="icon-button" aria-label="Create room" title="Create room" onClick={() => { setRoomError(''); setNewRoom(''); }}><Icon name="plus" size={17} /></button></div>
              {roomsLoading && <p className="sidebar-note">Finding rooms…</p>}
              {rooms.map(room => <button className="nav-item" key={room._id} aria-current={thread?.id === room._id} onClick={() => openRoom(room)}>
                <span className="nav-hash"><Icon name="hash" size={17} /></span><span className="item-copy"><strong>{room.name}</strong></span>
              </button>)}
              {newRoom !== null && <form className="new-room-form" onSubmit={submitRoom}>
                <input autoFocus aria-label="Room name" maxLength={48} placeholder="Room name" value={newRoom} onChange={event => setNewRoom(event.target.value)} />
                {roomError && <p className="error-msg" role="alert">{roomError}</p>}
                <div><button type="button" onClick={() => setNewRoom(null)}>Cancel</button><button type="submit" disabled={creating || !newRoom.trim()}>{creating ? 'Creating…' : 'Create'}</button></div>
              </form>}
            </> : <>
              <div className="section-title"><h2>Direct messages</h2></div>
              {conversations.length === 0 && <p className="sidebar-note">Select someone online to start a conversation.</p>}
              {conversations.map(item => <button key={item.id} className="nav-item" aria-current={thread?.id === item.id} onClick={() => openConversation(item)}>
                <Avatar name={item.user?.name} online={connection === 'connected' && item.online} />
                <span className="item-copy"><strong>{item.user?.name || 'Account unavailable'}</strong>{item.lastMessagePreview && <small>{item.lastMessagePreview}</small>}</span>
                {unread[item.id] && <i className="unread-dot" aria-label="Unread" />}
              </button>)}
              {people.some(person => !existingUserIds.has(person.userId)) && <div className="section-title"><h2>Start a chat</h2></div>}
              {people.filter(person => !existingUserIds.has(person.userId)).map(person => <button className="nav-item" key={person.userId} onClick={() => openPerson(person)}>
                <Avatar name={person.name} online /><span className="item-copy"><strong>{person.name}</strong></span>
              </button>)}
            </>}
          </motion.div>
        </div>
        <div className="profile">
          <Avatar name={user.name} online={connection === 'connected'} />
          <div className="item-copy"><strong>{user.name}</strong><small>{connectionLabel}</small></div>
          <button className="icon-button" title="Sign out" aria-label="Sign out" onClick={logout}><Icon name="logout" size={18} /></button>
        </div>
      </aside>

      <main className="chat-main">
        <header className="chat-header">
          <button className="icon-button mobile-menu" aria-label="Open chat navigation" onClick={() => setDrawer('navigation')}><Icon name="menu" /></button>
          <div className="thread-mark">{thread?.mode === 'dm' ? <Avatar name={title} online={peerOnline} /> : <Icon name="hash" size={23} />}</div>
          <div className="header-copy"><h1>{title}</h1><p>{thread?.mode === 'room' ? thread.description || 'Local room' : thread?.mode === 'dm' ? (peerUnavailable ? 'Direct message history' : peerOnline ? 'Online on this LAN' : 'Offline') : 'Choose a conversation'}</p></div>
          <button className="online-pill" aria-label="Show people on your LAN" aria-expanded={drawer === 'people'} onClick={() => {
            if (window.matchMedia('(min-width: 1051px)').matches) peopleHeading.current?.focus();
            else setDrawer(drawer === 'people' ? null : 'people');
          }}>
            <Icon name="people" size={17} /><span>{currentPeople.length} online</span>
          </button>
        </header>
        {connection !== 'connected' && <div className="chat-status" role="status">
          <span>{connection === 'reconnecting' ? 'Connection lost. Reconnecting to LanChat…' : connectionLabel}</span>
          <button onClick={() => socket.current?.connect()}>Reconnect</button>
        </div>}
        {error && <div className="chat-status error" role="alert"><span>{error}</span>
          {connection === 'connected' && (!thread || historyFailed) && <button onClick={() => {
            setError('');
            if (thread) setSocketEpoch(value => value + 1);
            else refreshRooms();
          }}>Retry</button>}
          <button className="icon-button" aria-label="Dismiss error" onClick={() => setError('')}><Icon name="close" size={17} /></button>
        </div>}

        <div className="timeline" aria-label="Chat history" ref={scroll} onScroll={event => {
          const box = event.currentTarget;
          const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 72;
          pinned.current = nearBottom;
          setAtBottom(nearBottom);
        }}>
          <motion.div key={key} className={`message-list ${!messages.length ? 'empty' : ''}`}
            initial={reduceMotion ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}>
            {!messages.length && <div className="empty-room">
              <span className="empty-emblem"><Icon name={thread?.mode === 'dm' ? 'chat' : 'hash'} size={35} /></span>
              <h2>{connection !== 'connected' ? 'Waiting for a connection…' : loading || roomsLoading ? 'Loading chat…' : thread ? `This is the start of ${thread.mode === 'room' ? '#' : 'your chat with '}${title}` : 'Choose a room or person'}</h2>
              {!loading && !roomsLoading && thread && !error && <p>{thread.mode === 'room' ? 'Send a message to everyone in this room.' : peerUnavailable ? 'This account can no longer receive messages.' : peerOnline ? 'Say hello to start the conversation.' : 'You can send a message when they come online.'}</p>}
            </div>}
            {messages.map((message, index) => {
              const previous = messages[index - 1];
              const day = formatDay(message.createdAt);
              const newDay = !previous || formatDay(previous.createdAt) !== day;
              const own = message.senderId === user.id;
              const grouped = !newDay && previous.senderId === message.senderId && Date.parse(message.createdAt) - Date.parse(previous.createdAt) < 60_000;
              return <React.Fragment key={message._id}>
                {newDay && <div className="date-divider"><time>{day}</time></div>}
                <motion.div className={`message-row ${own ? 'own' : ''} ${grouped ? 'grouped' : ''}`}
                  initial={!reduceMotion && !loading && index === messages.length - 1 ? { opacity: 0, y: 5 } : false}
                  animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.18 }}>
                  {!own && !grouped && <Avatar name={message.senderName} />}
                  <div className="message-content">
                    {!grouped && <div className="message-meta"><strong>{own ? 'You' : message.senderName}</strong><time dateTime={message.createdAt}>{formatTime(message.createdAt)}</time></div>}
                    <div className="message-bubble" title={grouped ? formatTime(message.createdAt) : undefined}>{message.content}</div>
                  </div>
                </motion.div>
              </React.Fragment>;
            })}
          </motion.div>
        </div>

        <footer className="composer">
          {!atBottom && <button className="jump-button" onClick={() => scroll.current?.scrollTo({ top: scroll.current.scrollHeight, behavior: reduceMotion ? 'instant' : 'smooth' })}><Icon name="down" size={17} /> Latest messages</button>}
          <div className="typing-line" aria-live="polite">
            {typingNames.length > 0 && <><span className="typing-dots"><i /><i /><i /></span>{typingNames.join(', ')} {typingNames.length === 1 ? 'is' : 'are'} typing…</>}
          </div>
          <form onSubmit={send}>
            <textarea aria-label="Message" rows={2} maxLength={4000} value={draft} onChange={event => changeDraft(event.target.value)}
              onBlur={stopTyping} disabled={!thread || peerUnavailable}
              onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); send(); }
              }}
              placeholder={thread ? `Message ${thread.mode === 'room' ? '#' : ''}${title}` : 'Select a room or person'} />
            <button className="send-button" type="submit" disabled={!canCompose || !draft.trim() || sending[key]} aria-label="Send message"><Icon name="send" size={18} /><span>{sending[key] ? 'Sending…' : 'Send'}</span></button>
          </form>
          <p className="composer-hint">{peerUnavailable ? 'This account can no longer receive messages.' : thread?.mode === 'dm' && !peerOnline ? 'You can draft a message while this person is offline.' : 'Enter to send · Shift + Enter for a new line'}</p>
        </footer>
      </main>

      <aside aria-label="Devices and people on this LAN" className={`people-panel ${drawer === 'people' ? 'open' : ''}`}>
        <div className="people-header"><span className="panel-icon"><Icon name="people" size={20} /></span>
          <div className="network-heading"><h2 tabIndex={-1} ref={peopleHeading} title={networkName}>{networkName}</h2><p>{devices.length} {devices.length === 1 ? 'device' : 'devices'} in LanChat</p></div>
          <button className="icon-button people-close" aria-label="Close people panel" onClick={() => setDrawer(null)}><Icon name="close" /></button>
        </div>
        <div className="people-list">
          <section aria-label="Connected devices">
            <div className="section-title"><h2>Connected devices</h2></div>
            {devices.map(device => <div className="person" key={device.id}>
              <span className="avatar lilac"><Icon name="wifi" size={17} /></span>
              <span className="item-copy">
                <strong>{device.name}{device.current ? ' · This device' : ''}</strong>
                <small title={device.accounts.join(', ')}>{device.accounts.join(', ')}</small>
              </span>
            </div>)}
            {devices.length === 0 && <p className="sidebar-note">{connection === 'connected' ? 'Looking for devices in LanChat…' : 'Devices appear once you connect.'}</p>}
          </section>
          <div className="section-title network-people-title"><h2>People</h2></div>
          {connection === 'connected' && <div className="person self"><Avatar name={user.name} online /><span className="item-copy"><strong>{user.name}</strong><small>You</small></span></div>}
          {people.map(person => <button className="person" key={person.userId} onClick={() => openPerson(person)} title={`Message ${person.name}`}>
            <Avatar name={person.name} online /><span className="item-copy"><strong>{person.name}</strong><small>{members.some(member => member.userId === person.userId) ? 'In this room' : 'Online'}</small></span><Icon name="chat" size={17} />
          </button>)}
          {people.length === 0 && <p className="sidebar-note">{connection === 'connected' ? 'No one else is online yet.' : 'People appear once you connect.'}</p>}
        </div>
      </aside>
    </div>
  );
}
