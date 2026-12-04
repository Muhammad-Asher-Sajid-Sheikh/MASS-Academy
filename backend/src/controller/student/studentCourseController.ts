import { type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import { PrismaClient, AuditActionType } from "../../generated/client.js"; // Adjust import path to your Prisma client
import { PrismaPg } from "@prisma/adapter-pg";
import { createAuditLog } from "../../utils/Audit.js";

const prisma = new PrismaClient({
  adapter: new PrismaPg({
    connectionString: process.env.DATABASE_URL,
  }),
});

interface AccessTokenPayload extends jwt.JwtPayload {
  id?: string;
  userId?: string;
}

const getAccessToken = (req: Request): string => {
  const authHeader = req.headers.authorization;

  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new Error("Access token is required");
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new Error("Access token is required");
  }

  return token;
};

const getUserId = (accessToken: string): string => {
  const secret = process.env.ACCESS_TOKEN_SECRET;

  if (!secret) {
    throw new Error("ACCESS_TOKEN_SECRET is not configured");
  }

  const decoded = jwt.verify(accessToken, secret) as AccessTokenPayload;
  const userId = decoded.id ?? decoded.userId;

  if (!userId) {
    throw new Error("User ID not found in access token");
  }

  return userId;
};

const getParamId = (req: Request): string => {
  const { id } = req.params;
  if (typeof id !== "string" || !id.trim()) {
    throw new Error("Invalid record ID");
  }
  return id;
};

const logStudentCourseActivity = async (
  req: Request,
  actionType: AuditActionType,
  actionDetails: string,
  performedBy?: string
) => {
  try {
    await createAuditLog({
      req,
      actionType,
      actionDetails,
      ...(performedBy !== undefined ? { performedBy } : {}),
    });
  } catch (error) {
    console.error("StudentCourse audit logging failed:", error);
  }
};

export const createStudentCourse = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const { studentId, courseId, status, enrolledAt } = req.body;

    if (!studentId || !courseId) {
      res.status(400).json({ message: "studentId and courseId are required" });
      return;
    }

    const cleanStudentId = String(studentId).trim();
    const cleanCourseId = String(courseId).trim();

    const [student, course] = await Promise.all([
      prisma.student.findUnique({ where: { id: cleanStudentId } }),
      prisma.course.findUnique({ where: { id: cleanCourseId } }),
    ]);

    if (!student) {
      res.status(404).json({ message: "Referenced student not found" });
      return;
    }
    if (!course) {
      res.status(404).json({ message: "Referenced course not found" });
      return;
    }

    const enrollment = await prisma.studentCourse.create({
      data: {
        studentId: cleanStudentId,
        courseId: cleanCourseId,
        status: status !== undefined ? String(status).trim() : "ACTIVE",
        ...(enrolledAt ? { enrolledAt: new Date(enrolledAt) } : {}),
      },
      include: {
        student: true,
        course: true,
      },
    });

    await logStudentCourseActivity(
      req,
      AuditActionType.CREATE,
      `Enrolled student ${cleanStudentId} in course ${cleanCourseId} (enrollment ${enrollment.id})`,
      userId
    );

    res.status(201).json({ data: enrollment });
  } catch (error: any) {
    if (error?.code === "P2002") {
      res.status(409).json({ message: "Student is already enrolled in this course" });
      return;
    }
    if (error?.code === "P2003") {
      res.status(400).json({ message: "Invalid studentId or courseId foreign key reference" });
      return;
    }
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("createStudentCourse error:", error);
    res.status(500).json({ message: "Failed to create course enrollment" });
  }
};

export const getAllStudentCourses = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const enrollments = await prisma.studentCourse.findMany({
      include: {
        student: true,
        course: true,
      },
      orderBy: { createdAt: "desc" },
    });

    await logStudentCourseActivity(
      req,
      AuditActionType.READ,
      `Fetched all student course enrollments (count: ${enrollments.length})`,
      userId
    );

    res.status(200).json({ data: enrollments });
  } catch (error: any) {
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("getAllStudentCourses error:", error);
    res.status(500).json({ message: "Failed to fetch course enrollments" });
  }
};

export const getStudentCourseById = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const enrollment = await prisma.studentCourse.findUnique({
      where: { id },
      include: {
        student: true,
        course: true,
      },
    });

    if (!enrollment) {
      res.status(404).json({ message: "Course enrollment not found" });
      return;
    }

    await logStudentCourseActivity(
      req,
      AuditActionType.READ,
      `Fetched student course enrollment ${enrollment.id}`,
      userId
    );

    res.status(200).json({ data: enrollment });
  } catch (error: any) {
    if (error?.message === "Invalid record ID") {
      res.status(400).json({ message: error.message });
      return;
    }
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("getStudentCourseById error:", error);
    res.status(500).json({ message: "Failed to fetch course enrollment" });
  }
};

export const updateStudentCourse = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.studentCourse.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Course enrollment not found" });
      return;
    }

    const { studentId, courseId, status, enrolledAt } = req.body;

    if (studentId !== undefined) {
      const student = await prisma.student.findUnique({ where: { id: String(studentId).trim() } });
      if (!student) {
        res.status(404).json({ message: "Referenced student not found" });
        return;
      }
    }

    if (courseId !== undefined) {
      const course = await prisma.course.findUnique({ where: { id: String(courseId).trim() } });
      if (!course) {
        res.status(404).json({ message: "Referenced course not found" });
        return;
      }
    }

    const updated = await prisma.studentCourse.update({
      where: { id },
      data: {
        ...(studentId !== undefined && { studentId: String(studentId).trim() }),
        ...(courseId !== undefined && { courseId: String(courseId).trim() }),
        ...(status !== undefined && { status: String(status).trim() }),
        ...(enrolledAt !== undefined && {
          enrolledAt: enrolledAt ? new Date(enrolledAt) : existing.enrolledAt,
        }),
      },
      include: {
        student: true,
        course: true,
      },
    });

    await logStudentCourseActivity(
      req,
      AuditActionType.UPDATE,
      `Updated student course enrollment ${updated.id}`,
      userId
    );

    res.status(200).json({ data: updated });
  } catch (error: any) {
    if (error?.code === "P2002") {
      res.status(409).json({ message: "Student is already enrolled in this course" });
      return;
    }
    if (error?.code === "P2003") {
      res.status(400).json({ message: "Invalid studentId or courseId foreign key reference" });
      return;
    }
    if (error?.message === "Invalid record ID") {
      res.status(400).json({ message: error.message });
      return;
    }
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("updateStudentCourse error:", error);
    res.status(500).json({ message: "Failed to update course enrollment" });
  }
};

export const deleteStudentCourse = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.studentCourse.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Course enrollment not found" });
      return;
    }

    await prisma.studentCourse.delete({
      where: { id },
    });

    await logStudentCourseActivity(
      req,
      AuditActionType.DELETE,
      `Deleted student course enrollment ${id}`,
      userId
    );

    res.status(200).json({ message: "Course enrollment deleted successfully" });
  } catch (error: any) {
    if (error?.message === "Invalid record ID") {
      res.status(400).json({ message: error.message });
      return;
    }
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("deleteStudentCourse error:", error);
    res.status(500).json({ message: "Failed to delete course enrollment" });
  }
};