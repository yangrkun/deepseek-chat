import { clearToken, getToken } from '../api.js';

function handleFrame(frame, onEvent) {
  const lines = frame.split('\n');
  for (const line of lines) {
    const trimmed = line.replace(/\r$/, '').trim();
    if (!trimmed.startsWith('data:')) continue;
    const jsonText = trimmed.slice(5).trim();
    if (!jsonText) continue;
    try {
      onEvent(JSON.parse(jsonText));
    } catch (err) {
      console.error('SSE 事件解析失败:', err, jsonText);
    }
  }
}

export async function streamChat(payload, { onEvent, signal } = {}) {
  const token = getToken();
  const headers = { 'Content-Type': 'application/json' };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const response = await fetch('/api/chat/stream', {
    method: 'POST',
    headers,
    body: JSON.stringify(payload),
    signal,
  });

  if (response.status === 401) {
    clearToken();
    if (window.location.pathname !== '/login') {
      window.location.href = '/login';
    }
    throw new Error('登录已失效，请重新登录');
  }

  if (!response.ok) {
    let message = '请求失败，请稍后重试';
    try {
      const data = await response.json();
      if (data && typeof data.detail === 'string') message = data.detail;
    } catch (err) {
      // 忽略非 JSON 错误体
    }
    throw new Error(message);
  }

  if (!response.body) {
    throw new Error('当前浏览器不支持流式响应');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    let separatorIndex = buffer.indexOf('\n\n');
    while (separatorIndex !== -1) {
      const frame = buffer.slice(0, separatorIndex);
      buffer = buffer.slice(separatorIndex + 2);
      if (frame.trim()) handleFrame(frame, onEvent);
      separatorIndex = buffer.indexOf('\n\n');
    }
  }

  buffer += decoder.decode();
  if (buffer.trim()) handleFrame(buffer, onEvent);
}
