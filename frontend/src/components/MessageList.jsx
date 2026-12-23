import { useEffect, useRef } from 'react';
import MessageItem from './MessageItem.jsx';

export default function MessageList({ messages, error }) {
  const bottomRef = useRef(null);

  useEffect(() => {
    if (bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'auto' });
    }
  }, [messages, error]);

  const isEmpty = messages.length === 0;

  return (
    <div className="messages-scroll">
      {isEmpty ? (
        <div className="welcome-box">
          <h2>我是 DeepSeek，有什么可以帮您？</h2>
        </div>
      ) : (
        <div className="messages-inner">
          {messages.map((message) => (
            <MessageItem key={message.id} message={message} />
          ))}
          {error && <div className="error-bar">{error}</div>}
          <div ref={bottomRef} />
        </div>
      )}
    </div>
  );
}
