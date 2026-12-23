import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

export default function MessageItem({ message }) {
  const [copied, setCopied] = useState(false);
  const timerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, []);

  if (message.role === 'user') {
    return (
      <div className="message-row user-row">
        <div className="user-bubble">{message.content}</div>
      </div>
    );
  }

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(message.content || '');
      setCopied(true);
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => setCopied(false), 1500);
    } catch (err) {
      console.error('复制失败:', err);
    }
  }

  const hasReasoning = Boolean(message.reasoning);
  const hasContent = Boolean(message.content);
  const hasSources = message.sources && message.sources.length > 0;
  const showThinking = message.loading && !hasContent && !message.searching;

  return (
    <div className="message-row assistant-row">
      <div className="assistant-content">
        {hasReasoning && (
          <details className="reasoning-box" open={message.loading && !hasContent}>
            <summary>已深度思考</summary>
            <div className="reasoning-text">{message.reasoning}</div>
          </details>
        )}

        {message.searching && <div className="searching-tip">正在联网搜索…</div>}

        {hasSources && (
          <div className="sources">
            <div className="sources-label">参考来源</div>
            <div className="source-cards">
              {message.sources.map((source, index) => (
                <a
                  key={`${source.url}-${index}`}
                  className="source-card"
                  href={source.url}
                  target="_blank"
                  rel="noreferrer"
                  title={source.title}
                >
                  <span className="source-title">{source.title}</span>
                  <span className="source-snippet">{source.snippet}</span>
                </a>
              ))}
            </div>
          </div>
        )}

        {hasContent && (
          <div className="markdown-body">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
          </div>
        )}

        {showThinking && (
          <div className="thinking-tip">
            <span className="dot" />
            <span className="dot" />
            <span className="dot" />
          </div>
        )}

        {hasContent && !message.loading && (
          <div className="message-actions">
            <button type="button" className="copy-btn" onClick={handleCopy}>
              {copied ? '已复制' : '复制'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
