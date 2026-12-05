/**
 * Integration tests for rooms, exams, seat generation and manual moves.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { prisma } from "../src/db.js";
import { api, auth, resetDb, seedCourse } from "./helpers.js";

type SeatView = {
  id: string;
  label: string;
  broken: boolean;
  accessible: boolean;
  leftHanded: boolean;
  student: { studentId: string; email: string } | null;
};

// Rooms, exams, seat generation and manual moves, in order. Each test builds on the last.
describe("rooms, exams and seating", () => {
  let instructor: { token: string };
  let proctor: { token: string };
  let student: { token: string };
  let offeringId: string;
  let anaMemberId: string;
  let roomA: { id: string; rows: { seats: { id: string; label: string }[] }[] };
  let roomB: { id: string };
  let examId: string;

  // Every seat across the exam's rooms, from the staff seating map.
  const allSeats = async (): Promise<SeatView[]> => {
    const res = await api().get(`/exams/${examId}/seating`).set(auth(proctor.token));
    return res.body.rooms.flatMap((r: { rows: { seats: SeatView[] }[] }) => r.rows.flatMap((row) => row.seats));
  };

  beforeAll(async () => {
    await resetDb();
    ({ instructor, proctor, student, offeringId, anaMemberId } = await seedCourse());
  });
  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("creates rooms whose rows have different lengths", async () => {
    const res = await api()
      .post("/rooms")
      .set(auth(instructor.token))
      .send({
        name: "BA 1130",
        building: "Bahen",
        rows: [
          { seats: 4 },
          { seats: [{ col: 0 }, { col: 1 }, { col: 3 }, { col: 4 }] }, // aisle at col 2
          { seats: [{ col: 0, accessible: true }, { col: 1, accessible: true }, { col: 2, broken: true }, { col: 3 }, { col: 4 }, { col: 5 }] },
        ],
      });
    expect(res.status).toBe(201);
    roomA = res.body.room;
    expect(roomA.rows.map((r) => r.seats.length)).toEqual([4, 4, 6]);
    expect(res.body.room.capacity).toBe(13);
    expect(roomA.rows[1].seats.map((s) => s.label)).toEqual(["B1", "B2", "B4", "B5"]);

    const b = await api().post("/rooms").set(auth(instructor.token)).send({ name: "BA 1160", rows: [{ seats: [{ col: 0, leftHanded: true }, { col: 1 }, { col: 2 }] }, { seats: 3 }] });
    roomB = b.body.room;
  });

  it("keeps empty rows as walkways, and needs at least one seat", async () => {
    const res = await api()
      .post("/rooms")
      .set(auth(instructor.token))
      .send({ name: "Walkway", rows: [{ label: "A", seats: 2 }, { seats: [] }, { label: "B", seats: [{ col: 0, label: "B1" }, { col: 3, label: "B2" }] }] });
    expect(res.status).toBe(201);
    // Row positions keep the gap, so the map can draw the walkway.
    expect(res.body.room.rows.map((r: { row: number }) => r.row)).toEqual([0, 2]);
    expect(res.body.room.rows[1].seats.map((s: { label: string }) => s.label)).toEqual(["B1", "B2"]);
    expect(res.body.room.capacity).toBe(4);

    const empty = await api().post("/rooms").set(auth(instructor.token)).send({ name: "Empty", rows: [{ seats: [] }] });
    expect(empty.status).toBe(400);
  });

  it("only lets instructors and proctors create rooms", async () => {
    const res = await api().post("/rooms").set(auth(student.token)).send({ name: "Nope", rows: [{ seats: 2 }] });
    expect(res.status).toBe(403);
    expect((await api().post("/rooms").set(auth(proctor.token)).send({ name: "TA room", rows: [{ seats: 2 }] })).status).toBe(201);
  });

  it("rejects a room with two seats in the same spot", async () => {
    const res = await api().post("/rooms").set(auth(instructor.token)).send({ name: "Bad", rows: [{ seats: [{ col: 0 }, { col: 0 }] }] });
    expect(res.status).toBe(400);
  });

  it("creates an exam in two rooms and generates seating", async () => {
    const exam = await api()
      .post(`/offerings/${offeringId}/exams`)
      .set(auth(instructor.token))
      .send({ title: "Midterm", startsAt: "2026-12-01T14:00:00Z", durationMinutes: 120, roomIds: [roomA.id, roomB.id] });
    expect(exam.status).toBe(201);
    examId = exam.body.exam.id;

    // Proctors can't regenerate seating; instructors can.
    expect((await api().post(`/exams/${examId}/seating/generate`).set(auth(proctor.token)).send({})).status).toBe(403);
    const gen = await api().post(`/exams/${examId}/seating/generate`).set(auth(instructor.token)).send({ seed: 7 });
    expect(gen.status).toBe(200);
    expect(gen.body.assigned).toBe(12); // 12 students, 19 usable seats
    expect(gen.body.unassigned).toEqual([]);

    const seats = await allSeats();
    expect(seats.find((s) => s.student?.email === "bo@mail.com")?.accessible).toBe(true);
    expect(seats.find((s) => s.student?.email === "cy@mail.com")?.leftHanded).toBe(true);
    expect(seats.some((s) => s.broken && s.student)).toBe(false);
  });

  it("shows a student their own seat", async () => {
    const res = await api().get("/me/exams").set(auth(student.token));
    expect(res.body.exams).toHaveLength(1);
    const exam = res.body.exams[0];
    const detail = await api().get(`/exams/${examId}`).set(auth(student.token));
    expect(detail.body.mySeat.seat.label).toBe(exam.seat.label);
    expect(detail.body.mySeat.room.rows.length).toBeGreaterThan(0);
    // Students can't see the full seating chart.
    expect((await api().get(`/exams/${examId}/seating`).set(auth(student.token))).status).toBe(403);
  });

  it("replaces the seating when it is regenerated", async () => {
    await api().post(`/exams/${examId}/seating/generate`).set(auth(instructor.token)).send({ seed: 99 });
    const res = await api().get("/me/exams").set(auth(student.token));
    expect(res.body.exams[0].seat).not.toBeNull();
  });

  it("refuses to remove a room that has students seated in it", async () => {
    const res = await api().put(`/exams/${examId}/rooms`).set(auth(instructor.token)).send({ roomIds: [roomA.id] });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("room_in_use");
  });

  it("lets staff move and swap students", async () => {
    const seats = await allSeats();
    const emptySeat = seats.find((s) => !s.broken && !s.student)!;
    const otherSeat = seats.find((s) => s.student && s.student.studentId !== anaMemberId)!;

    const move = await api().patch(`/exams/${examId}/assignments/${anaMemberId}`).set(auth(proctor.token)).send({ seatId: emptySeat.id });
    expect(move.status).toBe(200);

    const taken = await api().patch(`/exams/${examId}/assignments/${anaMemberId}`).set(auth(proctor.token)).send({ seatId: otherSeat.id });
    expect(taken.status).toBe(409);
    expect(taken.body.error.code).toBe("seat_taken");

    const swap = await api().patch(`/exams/${examId}/assignments/${anaMemberId}`).set(auth(proctor.token)).send({ seatId: otherSeat.id, swap: true });
    expect(swap.status).toBe(200);
    expect(swap.body.moves).toHaveLength(2);
    const otherNow = await prisma.seatAssignment.findUnique({ where: { examId_studentId: { examId, studentId: otherSeat.student!.studentId } } });
    expect(otherNow?.seatId).toBe(emptySeat.id);

    const broken = seats.find((s) => s.broken)!;
    expect((await api().patch(`/exams/${examId}/assignments/${anaMemberId}`).set(auth(proctor.token)).send({ seatId: broken.id })).status).toBe(400);

    const ana = await prisma.seatAssignment.findUniqueOrThrow({ where: { examId_studentId: { examId, studentId: anaMemberId } } });
    expect(ana.manual).toBe(true);
  });

  it("can unseat a student and seat them again by hand", async () => {
    expect((await api().delete(`/exams/${examId}/assignments/${anaMemberId}`).set(auth(proctor.token))).status).toBe(204);
    const seating = await api().get(`/exams/${examId}/seating`).set(auth(proctor.token));
    expect(seating.body.unassigned.map((s: { studentId: string }) => s.studentId)).toEqual([anaMemberId]);

    const free = (await allSeats()).find((s) => !s.broken && !s.student)!;
    const res = await api().patch(`/exams/${examId}/assignments/${anaMemberId}`).set(auth(proctor.token)).send({ seatId: free.id });
    expect(res.status).toBe(200);
    const again = await api().get("/me/exams").set(auth(student.token));
    expect(again.body.exams[0].seat.id).toBe(free.id);
  });

  it("handles many staff moving different students at the same time", async () => {
    // Serializable transactions that overlap get retried instead of failing with a 500.
    const seats = await allSeats();
    const seated = seats.filter((s) => s.student);
    const free = seats.filter((s) => !s.broken && !s.student);
    const moves = seated.slice(0, Math.min(seated.length, free.length)).map((s, i) =>
      api().patch(`/exams/${examId}/assignments/${s.student!.studentId}`).set(auth(proctor.token)).send({ seatId: free[i].id }),
    );
    const results = await Promise.all(moves);
    expect(results.map((r) => r.status)).toEqual(results.map(() => 200));
    const after = await allSeats();
    expect(new Set(after.filter((s) => s.student).map((s) => s.student!.studentId)).size).toBe(seated.length);
  });

  // The exam created above runs 2026-12-01 14:00-16:00 in rooms A and B.

  it("marks rooms busy only while the exam is actually running", async () => {
    const help = async (body: Record<string, unknown>, token = instructor.token) =>
      api().get("/rooms").query(body).set(auth(token));

    const during = await help({ startsAt: "2026-12-01T15:00:00Z", durationMinutes: 30 });
    expect(during.status).toBe(200);
    const busy = Object.fromEntries(during.body.rooms.map((r: { id: string; busy: boolean }) => [r.id, r.busy]));
    expect(busy[roomA.id]).toBe(true);
    expect(busy[roomB.id]).toBe(true);

    // Windows are half-open: an exam may start exactly when another ends.
    const after = await help({ startsAt: "2026-12-01T16:00:00Z", durationMinutes: 30 });
    expect(after.body.rooms.every((r: { busy: boolean }) => !r.busy)).toBe(true);
    const before = await help({ startsAt: "2026-12-01T13:30:00Z", durationMinutes: 30 });
    expect(before.body.rooms.every((r: { busy: boolean }) => !r.busy)).toBe(true);

    // Editing this exam shouldn't make its own rooms look busy.
    const own = await help({ startsAt: "2026-12-01T15:00:00Z", durationMinutes: 30, excludeExamId: examId });
    expect(own.body.rooms.every((r: { busy: boolean }) => !r.busy)).toBe(true);

    // Availability is extra information for staff, not something students need.
    expect((await help({ startsAt: "2026-12-01T15:00:00Z", durationMinutes: 30 }, student.token)).status).toBe(403);
  });

  it("refuses to create an exam that double-books a room", async () => {
    const clash = await api()
      .post(`/offerings/${offeringId}/exams`)
      .set(auth(instructor.token))
      .send({ title: "Clash", startsAt: "2026-12-01T15:00:00Z", durationMinutes: 60, roomIds: [roomA.id] });
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe("room_double_booked");
    expect(clash.body.error.details.conflicts[0].title).toBe("Midterm");

    // Starting exactly when the first exam ends is fine.
    const edge = await api()
      .post(`/offerings/${offeringId}/exams`)
      .set(auth(instructor.token))
      .send({ title: "Right after", startsAt: "2026-12-01T16:00:00Z", durationMinutes: 60, roomIds: [roomA.id] });
    expect(edge.status).toBe(201);
  });

  it("refuses to move an exam onto a room that is already booked", async () => {
    const titleOnly = await api().patch(`/exams/${examId}`).set(auth(instructor.token)).send({ title: "Midterm (renamed)" });
    expect(titleOnly.status).toBe(200);

    // 16:30 overlaps "Right after", which runs 16:00-17:00 in room A.
    const moved = await api()
      .patch(`/exams/${examId}`)
      .set(auth(instructor.token))
      .send({ startsAt: "2026-12-01T16:30:00Z", durationMinutes: 60 });
    expect(moved.status).toBe(409);
    expect(moved.body.error.code).toBe("room_double_booked");
  });

  it("refuses to add a room that another exam is using at that time", async () => {
    const roomC = await api().post("/rooms").set(auth(instructor.token)).send({ name: "BA 1170", rows: [{ seats: 2 }] });
    expect(roomC.status).toBe(201);
    const other = await api()
      .post(`/offerings/${offeringId}/exams`)
      .set(auth(instructor.token))
      .send({ title: "Overlap", startsAt: "2026-12-01T14:30:00Z", durationMinutes: 30, roomIds: [roomC.body.room.id] });
    expect(other.status).toBe(201);

    const add = await api()
      .put(`/exams/${examId}/rooms`)
      .set(auth(instructor.token))
      .send({ roomIds: [roomA.id, roomB.id, roomC.body.room.id] });
    expect(add.status).toBe(409);
    expect(add.body.error.code).toBe("room_double_booked");
  });
});
