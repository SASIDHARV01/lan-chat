import React, { useState, useEffect, useRef, useCallback } from 'react';
import { io } from 'socket.io-client';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../context/AuthContext';
import './Chat.css';

export default function Chat({ serverURL }) {
  const { user, token, logout, apiFetch } = useAuth();
  const [socket, setSocket]     = useState(null);
  const [tab, setTab]           = useState('rooms'); // rooms | dms

  const [rooms, setRooms]       = useState([]);
  const [conversations, setConversations] = useState([]);
  const [networkUsers, setNetworkUsers] = useState([]);

  // activeThread: { mode: 'room'|'dm', id, name, avatar, avatarColor }
  const [activeThread, setActiveThread] = useState(null);
  const [messages, setMessages] = useState([]);
  const [onlineUsers, setOnlineUsers] = useState([]);
  const [input, setInput]       = useState('');
  const [typingUsers, setTypingUsers] = useState({});
  const [connected, setConnected] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [newRoomName, setNewRoomName] = useState('');
  const [showNewRoom, setShowNewRoom] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  const messagesEndRef = useRef(null);
  const typingTimerRef = useRef(null);
  const socketRef = useRef(null);
  const activeThreadRef = useRef(null);
  activeThreadRef.current = activeThread;

  // ── Socket connection ────────────────────────────────────────────────
  useEffect(() => {
    const s = io(serverURL, { auth: { token }, transports: ['websocket'] });
    socketRef.current = s;
    setSocket(s);

    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));

    s.on('new_message', msg => {
      if (activeThreadRef.current?.mode === 'room' && activeThreadRef.current.id === msg.roomId) {
        setMessages(prev => [...prev, msg]);
      }
    });

    s.on('new_dm', msg => {
      if (activeThreadRef.current?.mode === 'dm' && activeThreadRef.current.id === msg.conversationId) {
        setMessages(prev => [...prev, msg]);
      }
      refreshConversations();
    });

    s.on('online_users', ({ users }) => setOnlineUsers(users));

    s.on('user_typing', ({ userId, name, conversationId }) => {
      if (activeThreadRef.current?.mode === 'dm' && activeThreadRef.current.id !== conversationId) return;
      setTypingUsers(prev => ({ ...prev, [userId]: name }));
    });
    s.on('user_stopped_typing', ({ userId }) => {
      setTypingUsers(prev => { const n = { ...prev }; delete n[userId]; return n; });
    });

    s.on('network_user_online', () => refreshNetworkUsers());
    s.on('network_user_offline', () => refreshNetworkUsers());

    return () => s.disconnect();
  }, [serverURL, token]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const refreshNetworkUsers = useCallback(() => {
    apiFetch('/api/chat/network-users').then(d => setNetworkUsers(d.users)).catch(() => {});
  }, [apiFetch]);

  const refreshConversations = useCallback(() => {
    apiFetch('/api/chat/conversations').then(d => setConversations(d.conversations)).catch(() => {});
  }, [apiFetch]);

  // Initial data load
  useEffect(() => {
    apiFetch('/api/chat/rooms').then(d => {
      setRooms(d.rooms);
      if (d.rooms.length > 0) openRoom(d.rooms[0]);
    }).catch(console.error);
    refreshNetworkUsers();
    refreshConversations();
  }, []);

  function resetThreadUI() {
    setMessages([]);
    setOnlineUsers([]);
    setTypingUsers({});
  }

  function openRoom(room) {
    if (!socketRef.current) return;
    resetThreadUI();
    setActiveThread({ mode: 'room', id: room._id, name: room.name, description: room.description });
    socketRef.current.emit('join_room', { roomId: room._id });
    apiFetch(`/api/chat/rooms/${room._id}/messages`).then(d => setMessages(d.messages)).catch(console.error);
  }

  async function openDM(otherUserId, presetName, presetAvatar) {
    if (!socketRef.current) return;
    try {
      const data = await apiFetch('/api/chat/conversations', {
        method: 'POST',
        body: JSON.stringify({ userId: otherUserId })
      });
      resetThreadUI();
      const convoUser = data.conversation.user || { name: presetName, avatar: presetAvatar };
      setActiveThread({ mode: 'dm', id: data.conversation.id, name: convoUser.name, avatar: convoUser.avatar, otherUserId });
      socketRef.current.emit('join_conversation', { conversationId: data.conversation.id });
      apiFetch(`/api/chat/conversations/${data.conversation.id}/messages`).then(d => setMessages(d.messages)).catch(console.error);
      refreshConversations();
    } catch (err) {
      alert(err.message);
    }
  }

  function openExistingConversation(convo) {
    resetThreadUI();
    setActiveThread({ mode: 'dm', id: convo.id, name: convo.user?.name, avatar: convo.user?.avatar, otherUserId: convo.user?.id });
    socketRef.current.emit('join_conversation', { conversationId: convo.id });
    apiFetch(`/api/chat/conversations/${convo.id}/messages`).then(d => setMessages(d.messages)).catch(console.error);
  }

  function sendMessage(e) {
    e.preventDefault();
    if (!input.trim() || !activeThread || !socketRef.current) return;
    if (activeThread.mode === 'room') {
      socketRef.current.emit('send_message', { roomId: activeThread.id, content: input.trim() });
    } else {
      socketRef.current.emit('send_dm', { conversationId: activeThread.id, content: input.trim() });
    }
    setInput('');
    stopTyping();
  }

  function handleInputChange(e) {
    setInput(e.target.value);
    if (activeThread && socketRef.current) {
      const payload = activeThread.mode === 'room' ? { roomId: activeThread.id } : { conversationId: activeThread.id };
      socketRef.current.emit('typing_start', payload);
      clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(stopTyping, 1500);
    }
  }

  function stopTyping() {
    clearTimeout(typingTimerRef.current);
    if (activeThread && socketRef.current) {
      const payload = activeThread.mode === 'room' ? { roomId: activeThread.id } : { conversationId: activeThread.id };
      socketRef.current.emit('typing_stop', payload);
    }
  }

  async function createRoom(e) {
    e.preventDefault();
    if (!newRoomName.trim()) return;
    try {
      const data = await apiFetch('/api/chat/rooms', {
        method: 'POST',
        body: JSON.stringify({ name: newRoomName.trim() })
      });
      setRooms(prev => [...prev, data.room]);
      setNewRoomName('');
      setShowNewRoom(false);
      openRoom(data.room);
    } catch (err) {
      alert(err.message);
    }
  }

  function handleLogout() {
    setLoggingOut(true);
    setTimeout(() => logout(), 320);
  }

  const typingList = Object.values(typingUsers).filter(n => n !== user.name);

  function formatTime(ts) {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function groupMessages(msgs) {
    const groups = [];
    for (let i = 0; i < msgs.length; i++) {
      const msg = msgs[i];
      const prev = msgs[i - 1];
      const isOwn = msg.senderId === user.id;
      const sameAuthor = prev && prev.senderId === msg.senderId && (new Date(msg.createdAt) - new Date(prev.createdAt)) < 60000;
      groups.push({ ...msg, isOwn, sameAuthor });
    }
    return groups;
  }

  // Users we can start a DM with but don't already have a conversation open with
  const conversationUserIds = new Set(conversations.map(c => c.user?.id));
  const startableUsers = networkUsers.filter(u => !conversationUserIds.has(u.userId));

  return (
    <motion.div
      className="chat-app"
      animate={loggingOut ? { opacity: 0, scale: 0.98 } : { opacity: 1, scale: 1 }}
      transition={{ duration: 0.3 }}
    >
      {/* Sidebar */}
      <aside className={`sidebar ${showSidebar ? 'open' : ''}`}>
        <div className="sidebar-header">
          <div className="sidebar-logo">
            <span style={{ color: 'var(--accent)', fontSize: 18 }}>⬡</span>
            <span className="sidebar-title">LAN Chat</span>
          </div>
          <div className={`conn-dot ${connected ? 'online' : 'offline'}`} title={connected ? 'Connected' : 'Disconnected'} />
        </div>

        {/* User info */}
        <div className="user-strip">
          <div className="avatar" style={{ background: user.avatarColor || 'var(--accent)' }}>{user.name[0].toUpperCase()}</div>
          <div className="user-info">
            <div className="user-name">{user.name}</div>
            <div className="user-phone">{user.phone}</div>
          </div>
          <motion.button whileTap={{ scale: 0.85, rotate: -20 }} className="btn-ghost icon-btn" onClick={handleLogout} title="Sign out">⏻</motion.button>
        </div>

        {/* Tabs */}
        <div className="sidebar-tabs">
          <button className={`tab-btn ${tab === 'rooms' ? 'active' : ''}`} onClick={() => setTab('rooms')}>Rooms</button>
          <button className={`tab-btn ${tab === 'dms' ? 'active' : ''}`} onClick={() => setTab('dms')}>Direct Messages</button>
        </div>

        <AnimatePresence mode="wait">
          {tab === 'rooms' ? (
            <motion.div key="rooms-tab" initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 8 }} transition={{ duration: 0.18 }}>
              <div className="section-label">Rooms on your WiFi</div>
              <div className="room-list">
                {rooms.map(room => (
                  <button
                    key={room._id}
                    className={`room-item ${activeThread?.mode === 'room' && activeThread.id === room._id ? 'active' : ''}`}
                    onClick={() => openRoom(room)}
                  >
                    <span className="room-hash">#</span>
                    <span className="room-name">{room.name}</span>
                  </button>
                ))}

                {showNewRoom ? (
                  <form onSubmit={createRoom} className="new-room-form">
                    <input
                      type="text"
                      placeholder="room-name"
                      value={newRoomName}
                      onChange={e => setNewRoomName(e.target.value)}
                      autoFocus
                      onBlur={() => { if (!newRoomName) setShowNewRoom(false); }}
                    />
                  </form>
                ) : (
                  <button className="new-room-btn" onClick={() => setShowNewRoom(true)}>+ New Room</button>
                )}
              </div>

              {onlineUsers.length > 0 && activeThread?.mode === 'room' && (
                <>
                  <div className="section-label">Online in #{activeThread?.name}</div>
                  <div className="online-list">
                    {onlineUsers.map(u => (
                      <div key={u.userId} className="online-user">
                        <div className="avatar sm">{u.name[0].toUpperCase()}</div>
                        <span>{u.name}</span>
                        <span className="online-dot" />
                      </div>
                    ))}
                  </div>
                </>
              )}
            </motion.div>
          ) : (
            <motion.div key="dms-tab" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.18 }}>
              {conversations.length > 0 && (
                <>
                  <div className="section-label">Conversations</div>
                  <div className="room-list">
                    {conversations.map(c => (
                      <button
                        key={c.id}
                        className={`room-item dm-item ${activeThread?.mode === 'dm' && activeThread.id === c.id ? 'active' : ''}`}
                        onClick={() => openExistingConversation(c)}
                      >
                        <div className="avatar sm" style={{ background: c.user?.avatarColor || 'var(--accent)' }}>{c.user?.avatar || '?'}</div>
                        <span className="room-name">{c.user?.name || 'Unknown'}</span>
                        {c.online && <span className="online-dot" style={{ marginLeft: 'auto' }} />}
                      </button>
                    ))}
                  </div>
                </>
              )}

              <div className="section-label">People on your WiFi right now</div>
              <div className="room-list">
                {startableUsers.length === 0 && (
                  <div className="empty-hint">No one else is online on this network yet.</div>
                )}
                {startableUsers.map(u => (
                  <button key={u.userId} className="room-item dm-item" onClick={() => openDM(u.userId, u.name, u.avatar)}>
                    <div className="avatar sm" style={{ background: u.avatarColor || 'var(--accent)' }}>{u.avatar || u.name[0].toUpperCase()}</div>
                    <span className="room-name">{u.name}</span>
                    <span className="online-dot" style={{ marginLeft: 'auto' }} />
                  </button>
                ))}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </aside>

      {/* Main chat */}
      <main className="chat-main">
        <div className="chat-header">
          <button className="btn-ghost icon-btn" onClick={() => setShowSidebar(s => !s)}>☰</button>
          <AnimatePresence mode="wait">
            {activeThread && (
              <motion.div
                key={activeThread.mode + activeThread.id}
                className="room-header-info"
                initial={{ opacity: 0, y: -6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 6 }}
                transition={{ duration: 0.2 }}
              >
                <span className="room-header-name">
                  {activeThread.mode === 'room' ? `# ${activeThread.name}` : activeThread.name}
                </span>
                {activeThread.mode === 'room' && activeThread.description && (
                  <span className="room-header-desc">{activeThread.description}</span>
                )}
                {activeThread.mode === 'dm' && <span className="room-header-desc">Direct message</span>}
              </motion.div>
            )}
          </AnimatePresence>
          <div className="header-spacer" />
          {activeThread?.mode === 'room' && (
            <div className="online-count">
              <span className="online-dot sm" />
              {onlineUsers.length} online
            </div>
          )}
        </div>

        <div className="messages-area">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeThread ? activeThread.mode + activeThread.id : 'empty'}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
            >
              {messages.length === 0 && (
                <div className="empty-room">
                  <div style={{ fontSize: 40 }}>👋</div>
                  <div>
                    Be the first to say something{activeThread?.mode === 'room' ? <> in <strong>#{activeThread?.name}</strong></> : ` to ${activeThread?.name}`}!
                  </div>
                </div>
              )}

              {groupMessages(messages).map((msg, idx) => (
                <motion.div
                  key={msg._id || msg.id || idx}
                  className={`message-row ${msg.isOwn ? 'own' : ''} ${msg.sameAuthor ? 'condensed' : ''}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18 }}
                >
                  {!msg.isOwn && !msg.sameAuthor && (
                    <div className="avatar">{msg.senderAvatar || msg.senderName[0].toUpperCase()}</div>
                  )}
                  {!msg.isOwn && msg.sameAuthor && <div className="avatar-placeholder" />}
                  <div className="message-body">
                    {!msg.sameAuthor && (
                      <div className="message-meta">
                        <span className="message-author">{msg.isOwn ? 'You' : msg.senderName}</span>
                        <span className="message-time">{formatTime(msg.createdAt)}</span>
                      </div>
                    )}
                    <div className={`bubble ${msg.isOwn ? 'own' : ''}`}>{msg.content}</div>
                  </div>
                </motion.div>
              ))}

              {typingList.length > 0 && (
                <div className="typing-indicator">
                  <div className="typing-dots"><span /><span /><span /></div>
                  <span>{typingList.join(', ')} {typingList.length === 1 ? 'is' : 'are'} typing…</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </motion.div>
          </AnimatePresence>
        </div>

        <form className="input-bar" onSubmit={sendMessage}>
          <input
            className="message-input"
            type="text"
            placeholder={activeThread ? `Message ${activeThread.mode === 'room' ? '#' + activeThread.name : activeThread.name}` : 'Select a room or person…'}
            value={input}
            onChange={handleInputChange}
            disabled={!activeThread || !connected}
          />
          <motion.button
            type="submit"
            className="send-btn"
            disabled={!input.trim() || !activeThread || !connected}
            whileTap={{ scale: 0.9 }}
          >
            ➤
          </motion.button>
        </form>
      </main>
    </motion.div>
  );
}
