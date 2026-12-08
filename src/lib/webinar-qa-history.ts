export interface OwnWebinarQuestion {
  id: string;
  question: string;
  sessionNumber: number | null;
  createdAt: string;
  /** 주최자가 글로 단 답변. 아직 없으면 null — 질문만 보여 준다. */
  answer?: string | null;
  answeredAt?: string | null;
}
