import { useState } from 'react';

export default function ChatInput({
  onSend,
  loading,
  models,
  model,
  onModelChange,
  deepThinking,
  onDeepThinkingChange,
  webSearch,
  onWebSearchChange,
}) {
  const [text, setText] = useState('');

  function submit() {
    const content = text.trim();
    if (!content || loading) return;
    setText('');
    onSend(content);
  }

  function handleKeyDown(event) {
    if (event.key === 'Enter' && !event.shiftKey) {
      if (event.nativeEvent.isComposing) return;
      event.preventDefault();
      submit();
    }
  }

  return (
    <div className="input-area">
      <div className="input-box">
        <textarea
          className="chat-textarea"
          rows={2}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder="给 DeepSeek 发送消息"
        />
        <div className="input-toolbar">
          <div className="input-toggles">
            <button
              type="button"
              className={`pill-toggle ${deepThinking ? 'active' : ''}`}
              onClick={() => onDeepThinkingChange(!deepThinking)}
            >
              深度思考
            </button>
            <button
              type="button"
              className={`pill-toggle ${webSearch ? 'active' : ''}`}
              onClick={() => onWebSearchChange(!webSearch)}
            >
              联网搜索
            </button>
          </div>

          <div className="input-right">
            <select
              className="model-select"
              value={model}
              onChange={(e) => onModelChange(e.target.value)}
            >
              {models.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="send-btn"
              onClick={submit}
              disabled={!text.trim() || loading}
              title="发送"
            >
              ↑
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
