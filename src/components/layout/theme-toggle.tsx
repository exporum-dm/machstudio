"use client";

import { useSyncExternalStore } from "react";
import { motion } from "framer-motion";
import { Sun, Moon } from "lucide-react";
import { toggleTheme } from "@/components/layout/shell-prefs";

const spring = { type: "spring", stiffness: 420, damping: 30 } as const;

// 다크/라이트 전환 토글. 앱은 <html>.dark 클래스 기반이며, 선택은 localStorage 에 영속.
// 깜빡임(FOUC) 방지는 루트 레이아웃의 프리-페인트 스크립트가 담당(클래스를 렌더 전에 적용).
/** `<html>` 의 dark 클래스를 구독 — 명령 팔레트(⌘K)에서 바꿔도 아이콘이 따라온다. */
function subscribeTheme(cb: () => void) {
  const observer = new MutationObserver(cb);
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
  return () => observer.disconnect();
}

export default function ThemeToggle() {
  // 서버 렌더에서는 false — 마운트 뒤 실제 값으로 맞춘다(기존 mounted 가드와 같은 결과).
  const isDark = useSyncExternalStore(subscribeTheme, () => document.documentElement.classList.contains("dark"), () => false);
  const toggle = () => toggleTheme();

  return (
    <motion.button
      whileHover={{ y: -1 }}
      whileTap={{ scale: 0.92 }}
      transition={spring}
      onClick={toggle}
      className="relative p-2 rounded-xl hover:bg-secondary transition-colors text-muted-foreground"
      aria-label={isDark ? "라이트 모드로 전환" : "다크 모드로 전환"}
      title={isDark ? "라이트 모드" : "다크 모드"}
    >
      <motion.span
        key={isDark ? "sun" : "moon"}
        initial={{ rotate: -90, opacity: 0 }}
        animate={{ rotate: 0, opacity: 1 }}
        transition={{ duration: 0.2 }}
        className="block"
      >
        {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
      </motion.span>
    </motion.button>
  );
}
