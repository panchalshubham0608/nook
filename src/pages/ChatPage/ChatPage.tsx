import { useEffect, useMemo, useState } from "react";
import styles from "./ChatPage.module.css";
import ChatSidebar, { type SidebarTab } from "./ChatSidebar";
import ConversationView from "./ConversationView";
import ConfirmDialog from "../../components/ConfirmDialog";
import NewChatModal from "../../components/NewChatModal";
import Toast from "../../components/Toast";
import { useToast } from "../../hooks/useToast";
import type { Chat, ChatRequest } from "../../types/chat";
import type { UserProfile } from "../../types/user";
import { authService } from "../../services/firebase/auth.service";
import { chatService } from "../../services/firebase/chat.service";
import { requestService } from "../../services/firebase/request.service";
import { getSelfChatId } from "../../utils/chatIds";
import { copyToClipboard } from "../../utils/copyToClipboard";

interface ChatPageProps {
    currentUser: UserProfile;
}

export default function ChatPage({ currentUser }: ChatPageProps) {
    const [chats, setChats] = useState<Chat[]>([]);
    const [activeChatId, setActiveChatId] = useState<string | null>(() =>
        getSelfChatId(currentUser.uid)
    );
    const [mobileShowChat, setMobileShowChat] = useState(false);
    const [sidebarTab, setSidebarTab] = useState<SidebarTab>("chats");

    const [incomingRequests, setIncomingRequests] = useState<ChatRequest[]>([]);
    const [outgoingRequests, setOutgoingRequests] = useState<ChatRequest[]>([]);

    const [showNewChatModal, setShowNewChatModal] = useState(false);
    const [showLogoutDialog, setShowLogoutDialog] = useState(false);

    const { toastMessage, visible, type, showToast } = useToast();

    useEffect(() => {
        void chatService
            .ensureSelfChat({
                uid: currentUser.uid,
                username: currentUser.username,
                displayName: currentUser.displayName,
            })
            .catch(() => {
                showToast("Could not initialize Saved Messages.", "error");
            });
    }, [currentUser.uid, currentUser.username, currentUser.displayName, showToast]);

    useEffect(() => {
        const unsubChats = chatService.subscribeToChats(
            currentUser.uid,
            (nextChats) => {
                setChats(nextChats);
            },
            () => {
                showToast("Could not load conversations.", "error");
            }
        );

        const unsubIncoming = requestService.subscribeToIncomingRequests(
            currentUser.uid,
            setIncomingRequests,
            () => {
                showToast("Could not load incoming requests.", "error");
            }
        );

        const unsubOutgoing = requestService.subscribeToOutgoingRequests(
            currentUser.uid,
            setOutgoingRequests,
            () => {
                showToast("Could not load sent requests.", "error");
            }
        );

        return () => {
            unsubChats();
            unsubIncoming();
            unsubOutgoing();
        };
    }, [currentUser.uid, showToast]);

    const activeChat = useMemo(
        () => chats.find((c) => c.id === activeChatId) ?? null,
        [chats, activeChatId]
    );

    const handleSelectChat = (chatId: string) => {
        setActiveChatId(chatId);
        setSidebarTab("chats");
        setMobileShowChat(true);
    };

    const handleCopyHandle = async () => {
        try {
            await copyToClipboard(`@${currentUser.username}`);
            showToast(`Copied @${currentUser.username}`, "success");
        } catch {
            showToast("Failed to copy username.", "error");
        }
    };

    const handleAcceptRequest = async (request: ChatRequest) => {
        try {
            const dmChatId = await requestService.acceptChatRequest(
                request,
                currentUser.uid
            );
            showToast(`Connected with @${request.fromUsername}`, "success");
            handleSelectChat(dmChatId);
        } catch {
            showToast("Failed to accept request.", "error");
        }
    };

    const handleDeclineRequest = async (request: ChatRequest) => {
        try {
            await requestService.declineChatRequest(request.id);
            showToast(`Declined request from @${request.fromUsername}`, "info");
        } catch {
            showToast("Failed to decline request.", "error");
        }
    };

    const handleCancelRequest = async (request: ChatRequest) => {
        try {
            await requestService.cancelChatRequest(request.id);
            showToast(`Cancelled request to @${request.toUsername}`, "info");
        } catch {
            showToast("Failed to cancel request.", "error");
        }
    };

    const handleConfirmLogout = async () => {
        setShowLogoutDialog(false);
        try {
            await authService.logout();
        } catch {
            showToast("Failed to log out.", "error");
        }
    };

    return (
        <div className={styles.viewport}>
            <div className={styles.shell}>
                <Toast message={toastMessage} type={type} visible={visible} />

                {showNewChatModal && (
                    <NewChatModal
                        open={showNewChatModal}
                        currentUser={currentUser}
                        onClose={() => setShowNewChatModal(false)}
                        onOpenChat={handleSelectChat}
                        onRequestSent={(username) => {
                            showToast(
                                `Chat request sent to @${username}`,
                                "success"
                            );
                            setSidebarTab("requests");
                            setMobileShowChat(false);
                        }}
                        onRequestAccepted={(chatId, username) => {
                            showToast(`Connected with @${username}`, "success");
                            handleSelectChat(chatId);
                        }}
                    />
                )}

                <ConfirmDialog
                    open={showLogoutDialog}
                    title="Log out?"
                    message="You'll need to sign in again to access your chats."
                    confirmText="Log out"
                    cancelText="Cancel"
                    variant="primary"
                    onConfirm={() => void handleConfirmLogout()}
                    onCancel={() => setShowLogoutDialog(false)}
                />

                <div
                    className={`${styles.sidebarPane} ${mobileShowChat ? styles.hiddenMobile : ""}`}
                >
                    <ChatSidebar
                        currentUser={currentUser}
                        chats={chats}
                        activeChatId={activeChatId}
                        activeTab={sidebarTab}
                        incomingRequests={incomingRequests}
                        outgoingRequests={outgoingRequests}
                        onTabChange={setSidebarTab}
                        onSelectChat={handleSelectChat}
                        onOpenNewChat={() => setShowNewChatModal(true)}
                        onCopyHandle={() => void handleCopyHandle()}
                        onAcceptRequest={handleAcceptRequest}
                        onDeclineRequest={handleDeclineRequest}
                        onCancelRequest={handleCancelRequest}
                        onRequestLogout={() => setShowLogoutDialog(true)}
                    />
                </div>

                <main
                    className={`${styles.chatPane} ${!mobileShowChat ? styles.hiddenMobile : ""}`}
                >
                    {activeChat ? (
                        <ConversationView
                            key={activeChat.id}
                            chat={activeChat}
                            currentUser={currentUser}
                            onBack={() => setMobileShowChat(false)}
                            onShowToast={showToast}
                        />
                    ) : (
                        <div className={styles.placeholder}>
                            <div className={styles.placeholderCard}>
                                <span
                                    className={styles.placeholderIcon}
                                    aria-hidden="true"
                                >
                                    <i className="fa-regular fa-comments" />
                                </span>
                                <p className={styles.placeholderTitle}>
                                    Select a conversation
                                </p>
                                <p className={styles.placeholderText}>
                                    Open Saved Messages for personal notes or
                                    pick a direct message from the sidebar.
                                </p>
                            </div>
                        </div>
                    )}
                </main>
            </div>
        </div>
    );
}
