import { History, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { DictationWord, LessonSummary, ReviewLog } from "../../../shared/types.ts";
import { localDateKey } from "../../lib/dates";
import { CheckinCalendar } from "./CheckinCalendar";
import { RecentReviewItem } from "./RecentReviewItem";

const formatSelectedDate = (dateKey: string) => {
  const [year, month, day] = dateKey.split("-").map(Number);
  return year && month && day ? `${year} 年 ${month} 月 ${day} 日` : dateKey;
};

export function PracticeRecords({
  logs,
  activityByDate,
  recentCheckinDays,
  correctionNow,
  lessons,
  wordById,
  onOpenReview,
}: {
  logs: ReviewLog[];
  activityByDate: ReadonlyMap<string, number>;
  recentCheckinDays: number;
  correctionNow: number;
  lessons: LessonSummary[];
  wordById: Map<string, DictationWord>;
  onOpenReview: (id: string) => void;
}) {
  const [showAllLogs, setShowAllLogs] = useState(false);
  const [selectedDate, setSelectedDate] = useState<string | null>(null);

  const filteredLogs = useMemo(
    () => (selectedDate ? logs.filter((log) => localDateKey(new Date(log.date)) === selectedDate) : logs),
    [logs, selectedDate],
  );
  const visibleLogs = selectedDate || showAllLogs ? filteredLogs : filteredLogs.slice(0, 6);

  return (
    <div className="practice-records">
      <div className="records-grid">
        <section className="panel">
          <div className="panel-title-row records-list-header">
            <div className="panel-heading"><History size={20} /><h2 id="practice-records-heading" tabIndex={-1}>最近默写</h2></div>
            {selectedDate ? (
              <button
                className="records-date-chip"
                type="button"
                onClick={() => setSelectedDate(null)}
              >
                <span>{formatSelectedDate(selectedDate)} · {filteredLogs.length} 场</span>
                <X size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>
          {logs.length > 0 && (
            <p className="muted">
              {selectedDate
                ? "当前仅显示所选日期的默写场次，点击上方标签或再次点击日历日期可查看全部。"
                : "每场默写都可回看，完成后 72 小时内可补记错字。"}
            </p>
          )}
          <div className="recent-list">
            {visibleLogs.length === 0 ? (
              <p className="muted">{selectedDate ? "这一天没有默写记录。" : "还没有默写记录。"}</p>
            ) : visibleLogs.map((log) => (
              <RecentReviewItem
                key={log.id}
                correctionNow={correctionNow}
                lessons={lessons}
                log={log}
                onOpenReview={() => onOpenReview(log.id)}
                wordById={wordById}
              />
            ))}
            {!selectedDate && filteredLogs.length > 6 ? (
              <button
                aria-expanded={showAllLogs}
                className="show-more-logs"
                type="button"
                onClick={() => setShowAllLogs((current) => !current)}
              >
                {showAllLogs ? "收起较早记录" : `查看全部 ${filteredLogs.length} 条记录`}
              </button>
            ) : null}
          </div>
        </section>

        <CheckinCalendar
          activityByDate={activityByDate}
          selectedDate={selectedDate}
          onSelectDate={setSelectedDate}
          totalCheckinDays={activityByDate.size}
          recentCheckinDays={recentCheckinDays}
        />
      </div>
    </div>
  );
}
