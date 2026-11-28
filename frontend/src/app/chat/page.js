import ChatInterface from "@/components/chat/ChatInterface";
import Header from "@/components/layout/Header";

export const metadata = {
  title: "Chat · NutriX",
};

export default function ChatPage() {
  return (
    <div className="nc-page">
      <Header />
      <ChatInterface />
    </div>
  );
}
