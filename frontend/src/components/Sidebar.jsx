export default function Sidebar({
  conversations,
  currentId,
  onSelect,
  onNew,
  onRename,
  onDelete,
  onLogout,
}) {
  return (
    <aside className="sidebar">
      <div className="sidebar-top">
        <button type="button" className="new-chat-btn" onClick={onNew}>
          ＋ 新建对话
        </button>
      </div>

      <div className="conversation-list">
        {conversations.length === 0 && (
          <div className="conversation-empty">暂无会话</div>
        )}
        {conversations.map((conv) => (
          <div
            key={conv.id}
            className={`conversation-item ${conv.id === currentId ? 'active' : ''}`}
            onClick={() => onSelect(conv.id)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') onSelect(conv.id);
            }}
          >
            <span className="conversation-title" title={conv.title}>
              {conv.title}
            </span>
            <span className="conversation-actions">
              <button
                type="button"
                className="icon-btn"
                title="重命名"
                onClick={(e) => {
                  e.stopPropagation();
                  onRename(conv);
                }}
              >
                ✎
              </button>
              <button
                type="button"
                className="icon-btn"
                title="删除"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete(conv);
                }}
              >
                🗑
              </button>
            </span>
          </div>
        ))}
      </div>

      <div className="sidebar-bottom">
        <div className="balance-text">余额：CNY 11.87</div>
        <div className="api-key-text">更换 API Key</div>
        <button type="button" className="logout-btn" onClick={onLogout}>
          退出登录
        </button>
      </div>
    </aside>
  );
}
