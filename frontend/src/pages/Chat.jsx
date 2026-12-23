import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { apiFetch, clearToken } from '../api.js';
import { streamChat } from '../utils/sse.js';
import Sidebar from '../components/Sidebar.jsx';
import MessageList from '../components/MessageList.jsx';
import ChatInput from '../components/ChatInput.jsx';

function normalizeStoredMessages(list) {
  return (list || []).map((item) => ({
    ...item,
    reasoning: item.reasoning || '',
    sources: [],
    loading: false,
    searching: false,
  }));
}

export default function Chat() {
  const navigate = useNavigate();
  const [conversations, setConversations] = useState([]);
  const [currentId, setCurrentId] = useState(null);
  const [messages, setMessages] = useState([]);
  const [models, setModels] = useState([]);
  const [model, setModel] = useState('flash');
  const [deepThinking, setDeepThinking] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const abortRef = useRef(null);

  const loadMessages = useCallback(async (id) => {
    try {
      const data = await apiFetch(`/conversations/${id}/messages`);
      setMessages(normalizeStoredMessages(data));
    } catch (err) {
      setError(err.message || '加载消息失败');
      setMessages([]);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function init() {
      try {
        const [convs, modelList] = await Promise.all([
          apiFetch('/conversations'),
          apiFetch('/models'),
        ]);
        if (cancelled) return;
        const conversationList = convs || [];
        const modelOptions = modelList || [];
        setConversations(conversationList);
        setModels(modelOptions);
        if (modelOptions.length > 0) {
          setModel((prev) =>
            modelOptions.some((item) => item.id === prev) ? prev : modelOptions[0].id
          );
        }
        if (conversationList.length > 0) {
          setCurrentId(conversationList[0].id);
          await loadMessages(conversationList[0].id);
        } else {
          setCurrentId(null);
          setMessages([]);
        }
      } catch (err) {
        if (!cancelled) setError(err.message || '初始化失败');
      }
    }
    init();
    return () => {
      cancelled = true;
      if (abortRef.current) abortRef.current.abort();
    };
  }, [loadMessages]);

  async function handleSelect(id) {
    if (loading || id === currentId) return;
    setCurrentId(id);
    setError('');
    setMessages([]);
    await loadMessages(id);
  }

  async function handleNew() {
    if (loading) return;
    try {
      const conv = await apiFetch('/conversations', { method: 'POST' });
      setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
      setCurrentId(conv.id);
      setMessages([]);
      setError('');
    } catch (err) {
      setError(err.message || '新建会话失败');
    }
  }

  async function handleRename(conv) {
    const input = window.prompt('请输入新标题', conv.title);
    if (input === null) return;
    const title = input.trim();
    if (!title) return;
    try {
      const updated = await apiFetch(`/conversations/${conv.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title }),
      });
      setConversations((prev) =>
        prev.map((item) => (item.id === conv.id ? { ...item, ...updated } : item))
      );
    } catch (err) {
      setError(err.message || '重命名失败');
    }
  }

  async function handleDelete(conv) {
    if (!window.confirm('确定删除该会话吗？')) return;
    try {
      await apiFetch(`/conversations/${conv.id}`, { method: 'DELETE' });
      const rest = conversations.filter((item) => item.id !== conv.id);
      setConversations(rest);
      if (currentId === conv.id) {
        if (rest.length > 0) {
          setCurrentId(rest[0].id);
          setError('');
          await loadMessages(rest[0].id);
        } else {
          setCurrentId(null);
          setMessages([]);
        }
      }
    } catch (err) {
      setError(err.message || '删除会话失败');
    }
  }

  function handleLogout() {
    clearToken();
    navigate('/login', { replace: true });
  }

  function updateMessage(id, updater) {
    setMessages((prev) => prev.map((item) => (item.id === id ? updater(item) : item)));
  }

  async function handleSend(content) {
    if (loading) return;
    setError('');
    setLoading(true);

    let convId = currentId;
    let assistantTempId = null;

    try {
      if (convId === null) {
        const conv = await apiFetch('/conversations', { method: 'POST' });
        convId = conv.id;
        setConversations((prev) => [conv, ...prev.filter((c) => c.id !== conv.id)]);
        setCurrentId(conv.id);
      }

      const now = Date.now();
      assistantTempId = `temp-assistant-${now}`;
      const userTempId = `temp-user-${now}`;

      setMessages((prev) => [
        ...prev,
        {
          id: userTempId,
          role: 'user',
          content,
          reasoning: '',
          model: null,
          sources: [],
          loading: false,
          searching: false,
        },
        {
          id: assistantTempId,
          role: 'assistant',
          content: '',
          reasoning: '',
          model: null,
          sources: [],
          loading: true,
          searching: false,
        },
      ]);

      const controller = new AbortController();
      abortRef.current = controller;

      await streamChat(
        {
          conversation_id: convId,
          content,
          model,
          deep_thinking: deepThinking,
          web_search: webSearch,
        },
        {
          signal: controller.signal,
          onEvent: (evt) => {
            if (!evt || !evt.type) return;
            if (evt.type === 'title') {
              setConversations((prev) =>
                prev.map((item) =>
                  item.id === convId ? { ...item, title: evt.title } : item
                )
              );
            } else if (evt.type === 'search_start') {
              updateMessage(assistantTempId, (m) => ({ ...m, searching: true }));
            } else if (evt.type === 'search_results') {
              updateMessage(assistantTempId, (m) => ({
                ...m,
                sources: evt.results || [],
                searching: false,
              }));
            } else if (evt.type === 'reasoning') {
              updateMessage(assistantTempId, (m) => ({
                ...m,
                reasoning: (m.reasoning || '') + (evt.delta || ''),
              }));
            } else if (evt.type === 'content') {
              updateMessage(assistantTempId, (m) => ({
                ...m,
                content: (m.content || '') + (evt.delta || ''),
              }));
            } else if (evt.type === 'done') {
              updateMessage(assistantTempId, (m) => ({
                ...m,
                loading: false,
                searching: false,
              }));
            } else if (evt.type === 'error') {
              setError(evt.message || '生成回答时出错，请稍后重试');
              updateMessage(assistantTempId, (m) => ({
                ...m,
                loading: false,
                searching: false,
              }));
            }
          },
        }
      );

      try {
        const refreshed = await apiFetch('/conversations');
        setConversations(refreshed || []);
      } catch (err) {
        // 列表刷新失败不影响当前对话展示
      }
    } catch (err) {
      if (err && err.name === 'AbortError') {
        setError('已停止生成');
      } else {
        setError((err && err.message) || '发送失败，请稍后重试');
      }
    } finally {
      if (assistantTempId) {
        updateMessage(assistantTempId, (m) => ({
          ...m,
          loading: false,
          searching: false,
        }));
      }
      setLoading(false);
      abortRef.current = null;
    }
  }

  return (
    <div className="chat-layout">
      <Sidebar
        conversations={conversations}
        currentId={currentId}
        onSelect={handleSelect}
        onNew={handleNew}
        onRename={handleRename}
        onDelete={handleDelete}
        onLogout={handleLogout}
      />
      <main className="chat-main">
        <MessageList messages={messages} error={error} />
        <ChatInput
          onSend={handleSend}
          loading={loading}
          models={models}
          model={model}
          onModelChange={setModel}
          deepThinking={deepThinking}
          onDeepThinkingChange={setDeepThinking}
          webSearch={webSearch}
          onWebSearchChange={setWebSearch}
        />
      </main>
    </div>
  );
}
