/**
 * Exam time/room conflicts.
 *
 * A room can only host one exam at a time. Windows are half-open: an exam
 * ending at 11:00 and another starting at 11:00 don't overlap.
 */
import type { Prisma } from "@prisma/client";
import { conflict } from "./errors.js";

type Tx = Prisma.TransactionClient;

export type RoomConflict = {
  examId: string;
  title: string;
  startsAt: Date;
  durationMinutes: number;
  roomIds: string[];
  roomNames: string[];
};

/** The instant an exam finishes. */
const endsAt = (exam: { startsAt: Date; durationMinutes: number }) =>
  new Date(exam.startsAt.getTime() + exam.durationMinutes * 60_000);

/** Other exams that use any of these rooms and overlap the requested window. */
export async function findRoomConflicts(
  tx: Tx,
  window: { roomIds: string[]; startsAt: Date; durationMinutes: number; excludeExamId?: string },
): Promise<RoomConflict[]> {
  const { roomIds, startsAt, durationMinutes, excludeExamId } = window;
  if (roomIds.length === 0) return [];

  const end = endsAt({ startsAt, durationMinutes });
  const exams = await tx.exam.findMany({
    where: {
      ...(excludeExamId ? { id: { not: excludeExamId } } : {}),
      startsAt: { lt: end },
      rooms: { some: { roomId: { in: roomIds } } },
    },
    include: { rooms: { where: { roomId: { in: roomIds } }, include: { room: true } } },
    orderBy: { startsAt: "asc" },
  });

  return exams
    .filter((exam) => endsAt(exam) > startsAt)
    .map((exam) => ({
      examId: exam.id,
      title: exam.title,
      startsAt: exam.startsAt,
      durationMinutes: exam.durationMinutes,
      roomIds: exam.rooms.map((r) => r.roomId),
      roomNames: exam.rooms.map((r) => r.room.name),
    }));
}

/** Throw 409 room_double_booked if another exam is using any of these rooms. */
export async function assertRoomsAvailable(
  tx: Tx,
  window: { roomIds: string[]; startsAt: Date; durationMinutes: number; excludeExamId?: string },
): Promise<void> {
  const conflicts = await findRoomConflicts(tx, window);
  if (conflicts.length === 0) return;

  const names = [...new Set(conflicts.flatMap((c) => c.roomNames))].sort();
  const list = names.map((name) => `"${name}"`).join(", ");
  throw conflict(
    "room_double_booked",
    `${list} ${names.length === 1 ? "is" : "are"} already booked for another exam at that time`,
    { conflicts },
  );
}
