-- 웨비나 Q&A 주최자 답변 (2026-12-08)
--
-- 질문자는 "내가 남긴 질문" 에서 자기 질문을 볼 수 있었는데, 거기 답이 달리지 않아
-- 질문을 보내고 나면 끝이었다. 라이브에서 말로 답한 질문도 나중에 다시 열면 질문만 남는다.
-- 주최자가 글로 답을 달면 그 자리에 같이 보이게 한다.
--
-- answeredAt 을 따로 두는 이유: status='answered' 는 "라이브에서 다뤘다" 는 운영 표시로도
-- 쓰여 왔다. 글로 쓴 답이 실제로 언제 달렸는지는 그것과 다른 사실이라 섞지 않는다.
ALTER TABLE "WebinarQA" ADD COLUMN IF NOT EXISTS "answer" TEXT;
ALTER TABLE "WebinarQA" ADD COLUMN IF NOT EXISTS "answeredAt" TIMESTAMP(3);
