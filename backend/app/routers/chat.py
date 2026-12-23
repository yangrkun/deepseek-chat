import json
import logging
import time
from typing import Iterator

from fastapi import APIRouter, Depends
from fastapi.responses import StreamingResponse
from openai import OpenAI
from sqlalchemy import func
from sqlalchemy.orm import Session

from ..config import get_settings
from ..database import SessionLocal
from ..deps import get_current_user, get_db, get_owned_conversation
from ..models import Conversation, Message, User
from ..schemas import ChatRequest
from ..services.search import search_web

logger = logging.getLogger(__name__)

router = APIRouter(tags=["chat"])

MODELS = [
    {"id": "flash", "name": "DeepSeek-V4.1-Flash"},
    {"id": "pro", "name": "DeepSeek-V4.1-Pro"},
]

BASE_SYSTEM_PROMPT = "你是一个乐于助人的 AI 助手，请用 Markdown 格式清晰、准确地回答用户的问题。"
CONTEXT_LIMIT = 20
MOCK_CHUNK_DELAY_SECONDS = 0.03


@router.get("/models")
def list_models():
    return MODELS


def resolve_model_id(model_key: str) -> str:
    settings = get_settings()
    if model_key == "flash":
        return settings.MODEL_FLASH or "deepseek-chat"
    return settings.MODEL_PRO or "deepseek-reasoner"


def sse_event(payload: dict) -> str:
    return "data: " + json.dumps(payload, ensure_ascii=False) + "\n\n"


def build_system_prompt(results: list[dict[str, str]] | None) -> str:
    if not results:
        return BASE_SYSTEM_PROMPT

    lines = [
        BASE_SYSTEM_PROMPT,
        "",
        "以下是联网搜索结果，请结合这些结果回答用户问题，并在回答中注明来源链接（使用 Markdown 链接格式 [标题](URL)）：",
    ]
    for index, item in enumerate(results, start=1):
        lines.append(
            f"{index}. {item.get('title', '')}\n   链接：{item.get('url', '')}\n   摘要：{item.get('snippet', '')}"
        )
    return "\n".join(lines)


def build_llm_messages(
    system_prompt: str, history: list[Message]
) -> list[dict[str, str]]:
    messages = [{"role": "system", "content": system_prompt}]
    for message in history:
        if message.role in ("user", "assistant"):
            messages.append({"role": message.role, "content": message.content})
    return messages


def mock_reasoning_chunks(payload: ChatRequest) -> list[str]:
    query_preview = payload.content[:30]
    return [
        f"用户的问题是：「{query_preview}」。",
        "我需要先理解问题的核心诉求，再组织一个结构清晰的回答。",
        "当前处于 MOCK 模式，我会输出一段包含二级标题、加粗、无序列表和代码块的演示内容。",
        "如果开启了联网搜索，还需要在回答末尾附上来源链接。",
        "最后检查一下 Markdown 语法，然后开始输出正文。",
    ]


def mock_content_chunks(
    payload: ChatRequest, results: list[dict[str, str]] | None
) -> list[str]:
    query_preview = payload.content.replace("\n", " ")[:30]
    chunks = [
        f"## 关于「{query_preview}」的回答\n\n",
        "这是一段由 **MOCK 模式** 生成的流式演示回答，",
        "用于在没有配置真实 API Key 时验证前后端联动。\n\n",
        "### 核心要点\n\n",
        "- 第一，本项目使用 **FastAPI** 提供后端接口，",
        "并通过 SSE 将内容逐段推送到浏览器；\n",
        "- 第二，前端使用 `fetch` + `ReadableStream` 解析事件流，",
        "并把增量的 Markdown 实时渲染出来；\n",
        "- 第三，深度思考内容与正文分开传输，",
        "在界面上以可折叠的灰色思考区展示；\n",
        "- 第四，联网搜索会先返回来源卡片，",
        "再让模型结合搜索结果作答。\n\n",
        "### 示例代码\n\n",
        "```python\n",
        "from fastapi import FastAPI\n\n",
        "app = FastAPI()\n\n",
        '@app.get("/api/health")\n',
        'def health():\n    return {"status": "ok"}\n',
        "```\n\n",
        "以上内容仅用于演示流式 Markdown 渲染效果。",
    ]

    if results:
        chunks.append("\n\n### 参考来源\n\n")
        links = "\n".join(
            f"- [{item.get('title', '')}]({item.get('url', '')})：{item.get('snippet', '')}"
            for item in results
        )
        chunks.append(links)

    return chunks


def _save_assistant_message(
    conversation_id: int,
    content: str,
    reasoning: str | None,
    model_id: str,
) -> int:
    with SessionLocal() as db:
        assistant = Message(
            conversation_id=conversation_id,
            role="assistant",
            content=content,
            reasoning=reasoning or None,
            model=model_id,
        )
        db.add(assistant)
        db.query(Conversation).filter(Conversation.id == conversation_id).update(
            {Conversation.updated_at: func.now()}
        )
        db.commit()
        db.refresh(assistant)
        return assistant.id


def stream_events(
    payload: ChatRequest,
    conversation_id: int,
    model_id: str,
    history: list[Message],
    title_event: dict | None,
) -> Iterator[str]:
    settings = get_settings()
    reasoning_parts: list[str] = []
    content_parts: list[str] = []
    search_results: list[dict[str, str]] | None = None

    try:
        if title_event is not None:
            yield sse_event(title_event)

        if payload.web_search:
            yield sse_event({"type": "search_start", "query": payload.content})
            search_results = search_web(payload.content)
            yield sse_event({"type": "search_results", "results": search_results})

        system_prompt = build_system_prompt(search_results)

        if settings.MOCK_LLM:
            if payload.deep_thinking:
                for chunk in mock_reasoning_chunks(payload):
                    reasoning_parts.append(chunk)
                    yield sse_event({"type": "reasoning", "delta": chunk})
                    time.sleep(MOCK_CHUNK_DELAY_SECONDS)
            for chunk in mock_content_chunks(payload, search_results):
                content_parts.append(chunk)
                yield sse_event({"type": "content", "delta": chunk})
                time.sleep(MOCK_CHUNK_DELAY_SECONDS)
        else:
            client = OpenAI(
                api_key=settings.DEEPSEEK_API_KEY,
                base_url=settings.DEEPSEEK_BASE_URL,
                timeout=60,
            )
            stream = client.chat.completions.create(
                model=model_id,
                messages=build_llm_messages(system_prompt, history),
                stream=True,
                extra_body={
                    "thinking": {
                        "type": "enabled" if payload.deep_thinking else "disabled"
                    }
                },
            )
            for chunk in stream:
                if not chunk.choices:
                    continue
                delta = chunk.choices[0].delta
                reasoning_delta = getattr(delta, "reasoning_content", None)
                if reasoning_delta:
                    reasoning_parts.append(reasoning_delta)
                    yield sse_event({"type": "reasoning", "delta": reasoning_delta})
                content_delta = delta.content
                if content_delta:
                    content_parts.append(content_delta)
                    yield sse_event({"type": "content", "delta": content_delta})

        content_text = "".join(content_parts)
        reasoning_text = "".join(reasoning_parts)
        message_id = _save_assistant_message(
            conversation_id=conversation_id,
            content=content_text,
            reasoning=reasoning_text if reasoning_text else None,
            model_id=model_id,
        )
        yield sse_event({"type": "done", "message_id": message_id})
    except Exception:
        logger.exception("流式对话生成失败")
        content_text = "".join(content_parts)
        reasoning_text = "".join(reasoning_parts)
        if content_text or reasoning_text:
            try:
                _save_assistant_message(
                    conversation_id=conversation_id,
                    content=content_text,
                    reasoning=reasoning_text if reasoning_text else None,
                    model_id=model_id,
                )
            except Exception:
                logger.exception("保存部分助手消息失败")
        yield sse_event({"type": "error", "message": "生成回答时出错，请稍后重试"})


@router.post("/chat/stream")
def chat_stream(
    payload: ChatRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    conversation = get_owned_conversation(db, payload.conversation_id, current_user)

    user_message = Message(
        conversation_id=conversation.id,
        role="user",
        content=payload.content,
    )
    db.add(user_message)

    title_event: dict | None = None
    if conversation.title == "新对话":
        new_title = payload.content[:20]
        conversation.title = new_title
        title_event = {"type": "title", "title": new_title}
    conversation.updated_at = func.now()
    db.commit()

    history = (
        db.query(Message)
        .filter(Message.conversation_id == conversation.id)
        .order_by(Message.id.desc())
        .limit(CONTEXT_LIMIT)
        .all()
    )
    history.reverse()

    model_id = resolve_model_id(payload.model)
    conversation_id = conversation.id
    db.close()

    return StreamingResponse(
        stream_events(payload, conversation_id, model_id, history, title_event),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "X-Accel-Buffering": "no",
        },
    )
