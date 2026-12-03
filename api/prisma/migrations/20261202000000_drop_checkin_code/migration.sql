-- Check-in codes existed for QR check-in, which was replaced by student card scanning.
DROP INDEX "SeatAssignment_examId_checkinCode_key";

ALTER TABLE "SeatAssignment" DROP COLUMN "checkinCode";
