"use client";

import { useCallback, Suspense, useEffect, useRef, useState } from "react";
import { socket } from "../../lib/socket";
import { useSearchParams, useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import Navbar from "../../app/components/navbar";
import { IoSend } from "react-icons/io5";
import Image from "next/image";

function ChatContent() {
  const { data: session, status } = useSession();
  const router = useRouter();
  const currentUser = session;
  const userId = session?.user?.id;

  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [showUserList, setShowUserList] = useState(false);
  const [chatHistory, setChatHistory] = useState([]);

  const bottomRef = useRef(null);
  const isInitialLoad = useRef(true);
  const chatContainerRef = useRef(null);

  const searchParams = useSearchParams();
  const roomId = searchParams.get("roomId") || "";

  const fetchHistory = useCallback(async () => {
    if (!userId) return;
    try {
      const res = await fetch(`/api/chat?userId=${userId}`);
      if (!res.ok) throw new Error("Gagal mengambil histori chat");
      const data = await res.json();
      if (Array.isArray(data)) {
        setChatHistory(data);
      }
    } catch (err) {
      console.error(err);
    }
  }, [userId]);

  useEffect(() => {
    if (status !== "authenticated" || !userId) return;

    let cancelled = false;

    async function initChatList() {
      try {
        const res = await fetch(`/api/chat?userId=${userId}`);
        if (!res.ok) throw new Error("Gagal mengambil histori chat");
        const data = await res.json();
        if (!cancelled) {
          if (Array.isArray(data)) {
            setChatHistory(data);
          }
          setShowUserList(!roomId);
        }
      } catch (err) {
        console.error(err);
      }
    }

    void initChatList();
    return () => {
      cancelled = true;
    };
  }, [status, userId, roomId]);

  useEffect(() => {
    if (!userId) return;

    socket.emit("join-personal-room", userId);

    const handleUpdateChatList = (data) => {
      setChatHistory((prev) => {
        const existingIndex = prev.findIndex((c) => c.roomId === data.roomId);
        if (existingIndex === -1) {
          void fetchHistory();
          return prev;
        }

        const updatedList = [...prev];
        updatedList[existingIndex] = {
          ...updatedList[existingIndex],
          lastMessage: data.lastMessage,
          updatedAt: data.updatedAt,
        };

        return updatedList.sort(
          (a, b) =>
            new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
        );
      });
    };

    socket.on("update-chat-list", handleUpdateChatList);

    return () => socket.off("update-chat-list", handleUpdateChatList);
  }, [userId, fetchHistory]);

  useEffect(() => {
    if (!userId || !roomId) return;

    let cancelled = false;
    socket.emit("join-room", roomId);

    const loadMessages = async () => {
      try {
        const res = await fetch(`/api/messages?roomId=${roomId}`);
        if (res.ok) {
          const data = await res.json();
          if (!cancelled) {
            setMessages(Array.isArray(data) ? data : []);
            isInitialLoad.current = true;
          }
        }
      } catch (err) {
        console.error("Gagal memuat pesan:", err);
      }
    };

    void loadMessages();
    return () => {
      cancelled = true;
    };
  }, [roomId, userId]);

  useEffect(() => {
    const handleNewMessage = (msg, serverOffset) => {
      if (msg.roomId === roomId) {
        setMessages((prev) => [...prev, msg]);
        if (serverOffset && socket.auth) {
          socket.auth.serverOffset = serverOffset;
        }
      }
    };

    socket.on("newMessage", handleNewMessage);
    return () => socket.off("newMessage", handleNewMessage);
  }, [roomId]);

  useEffect(() => {
    if (roomId && messages.length > 0) {
      const scrollToBottom = () => {
        if (bottomRef.current) {
          bottomRef.current.scrollIntoView({
            behavior: isInitialLoad.current ? "auto" : "smooth",
          });
          isInitialLoad.current = false;
        }
      };

      const timer1 = setTimeout(scrollToBottom, 50);
      const timer2 = setTimeout(scrollToBottom, 200);

      return () => {
        clearTimeout(timer1);
        clearTimeout(timer2);
      };
    }
  }, [messages, roomId]);

  useEffect(() => {
    isInitialLoad.current = true;
  }, [roomId]);

  const sendMessage = async () => {
    if (!input.trim() || !roomId) return;

    const currentChat = chatHistory.find((c) => c.roomId === roomId);
    const receiverId = currentChat?.otherUserId;

    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ roomId, senderId: userId, content: input }),
      });

      if (res.ok) {
        const data = await res.json();
        setInput("");

        socket.emit("sendMessage", {
          room: roomId,
          message: data,
          receiverId: receiverId,
        });

        setChatHistory((prev) => {
          const updated = prev.map((chat) =>
            chat.roomId === roomId
              ? {
                  ...chat,
                  lastMessage: data.content,
                  updatedAt: data.createdAt,
                }
              : chat,
          );
          return updated.sort(
            (a, b) => new Date(b.updatedAt) - new Date(a.updatedAt),
          );
        });
      }
    } catch (err) {
      console.error("Gagal mengirim pesan:", err);
    }
  };

  // Render format pesan jika berupa Card Produk
  const renderMessageContent = (content) => {
    if (content.startsWith("[PRODUK_CARD]")) {
      try {
        const product = JSON.parse(content.replace("[PRODUK_CARD]", ""));
        return (
          <div
            onClick={() => router.push(`/produk/${product.productId}`)}
            className="cursor-pointer bg-white dark:bg-slate-900 text-slate-900 dark:text-white p-3 rounded-xl border border-slate-200 dark:border-slate-700 flex gap-3 items-center hover:shadow-md transition"
          >
            {product.gambar && (
              <Image
                src={product.gambar}
                alt={product.nama}
                loading="eager"
                width={60}
                height={60}
                className="w-14 h-14 object-cover rounded-lg border border-slate-200 dark:border-slate-700"
              />
            )}
            <div className="flex flex-col text-xs space-y-1">
              <span className="font-bold line-clamp-1">{product.nama}</span>
              <span className="text-indigo-600 dark:text-indigo-400 font-semibold">
                Rp {product.harga?.toLocaleString("id-ID")}
              </span>
              <span className="text-slate-500 dark:text-slate-400">
                Warna: {product.warna} | Ukuran: {product.ukuran}
              </span>
              <span className="text-[10px] text-blue-500 underline font-semibold mt-1">
                Klik untuk lihat produk →
              </span>
            </div>
          </div>
        );
      } catch (e) {
        console.error(e);
      }
    }
    return <p className="text-sm leading-relaxed">{content}</p>;
  };

  if (status === "loading") {
    return (
      <div className="flex h-screen items-center justify-center bg-blue-400 dark:bg-blue-900 text-white">
        Loading session...
      </div>
    );
  }

  return (
    <>
      <Navbar className="fixed z-50" currentUser={currentUser} />
      <div className="pt-20 h-screen flex flex-col bg-blue-400 dark:bg-blue-900 dark:text-white transition-colors">
        <div className="flex flex-col flex-1 max-w-2xl w-full mx-auto shadow-lg overflow-hidden">
          {/* HEADER */}
          <div className="w-full font-bold flex items-center gap-3 bg-blue-500 dark:bg-blue-950 p-4 border-blue-100 border-b shrink-0">
            <button
              onClick={() => {
                setShowUserList(true);
                router.push("/chat");
                void fetchHistory();
              }}
              className={`p-2 rounded-full transition-colors ${
                showUserList
                  ? "hidden"
                  : "bg-gray-550 dark:bg-blue-900 hover:bg-blue-600 hover:dark:bg-blue-950"
              }`}
            >
              ←
            </button>
            <span className="truncate">
              {showUserList
                ? "Semua Pesan"
                : `${chatHistory.find((c) => c.roomId === roomId)?.otherUser || "?"}`}
            </span>
          </div>

          <div
            ref={chatContainerRef}
            className="flex-1 overflow-y-auto relative bg-blue-600 dark:bg-blue-950 transition-colors p-4"
          >
            {showUserList ? (
              <div className="absolute inset-0 bg-blue-200 dark:bg-blue-950 z-10 overflow-y-auto">
                {chatHistory.length > 0 ? (
                  chatHistory.map((chat) => (
                    <div
                      key={chat.roomId}
                      onClick={() => {
                        isInitialLoad.current = true;
                        setShowUserList(false);
                        router.push(
                          `/chat?roomId=${encodeURIComponent(chat.roomId)}`,
                        );
                      }}
                      className="flex items-center p-4 m-2 border-blue-100 rounded-2xl hover:bg-blue-100 hover:dark:bg-blue-900 cursor-pointer transition"
                    >
                      <div className="w-12 h-12 bg-indigo-500 text-white rounded-full flex items-center justify-center font-bold text-lg mr-4 shadow-sm">
                        {chat.otherUser?.[0]?.toUpperCase() || "?"}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex justify-between items-baseline">
                          <p className="font-bold text-gray-900 dark:text-white truncate">
                            {chat.otherUser}
                          </p>
                        </div>
                        <p className="text-sm text-gray-500 dark:text-white truncate">
                          {chat.lastMessage.startsWith("[PRODUK_CARD]")
                            ? "[Mengirim kartu produk]"
                            : chat.lastMessage}
                        </p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-center mt-10 text-gray-400">
                    Belum ada percakapan.
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col w-full">
                {messages.map((msg, idx) => (
                  <div
                    key={msg.id ?? `msg-${idx}`}
                    className={`flex mb-4 w-full ${
                      msg.senderId === userId ? "justify-end" : "justify-start"
                    }`}
                  >
                    <div
                      className={`px-4 py-2 rounded-2xl max-w-[80%] shadow-sm wrap-break-word md:max-w-[60%] w-fit ${
                        msg.senderId === userId
                          ? "bg-indigo-500 text-white rounded-tr-none"
                          : "bg-indigo-500 text-white border rounded-tl-none"
                      }`}
                    >
                      {renderMessageContent(msg.content)}
                      <span className="text-[10px] opacity-70 block text-right mt-1">
                        {msg.createdAt
                          ? new Date(msg.createdAt).toLocaleTimeString([], {
                              hour: "2-digit",
                              minute: "2-digit",
                            })
                          : ""}
                      </span>
                    </div>
                  </div>
                ))}

                <div ref={bottomRef}></div>
              </div>
            )}
          </div>

          {!showUserList && (
            <div className="p-4 bg-blue-500 dark:bg-blue-950 border-t flex gap-2 transition-colors shrink-0">
              <input
                className="flex-1 border border-gray-300 rounded-full px-4 py-2 text-sm focus:outline-none focus:border-indigo-500 transition bg-blue-600 text-white dark:bg-blue-900"
                placeholder="Ketik pesan..."
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && sendMessage()}
              />
              <button
                onClick={sendMessage}
                className="bg-indigo-500 hover:bg-indigo-600 text-white p-2 rounded-full w-10 h-10 flex items-center justify-center transition shadow-md"
              >
                <IoSend />
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-blue-400 text-white">
          Loading Chat...
        </div>
      }
    >
      <ChatContent />
    </Suspense>
  );
}
