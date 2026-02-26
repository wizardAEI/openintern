import { BrowserRouter, Routes, Route } from "react-router-dom";
import { HomePage } from "./pages/HomePage";
import { ChatPage } from "./pages/ChatPage";
import { MeetingPage } from "./pages/MeetingPage";
import { MemoryPage } from "./pages/MemoryPage";

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/chat" element={<ChatPage />} />
        <Route path="/meeting" element={<MeetingPage />} />
        <Route path="/memory" element={<MemoryPage />} />
      </Routes>
    </BrowserRouter>
  );
}
