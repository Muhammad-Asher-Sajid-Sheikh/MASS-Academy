import { type Request, type Response } from "express";
import jwt from "jsonwebtoken";
import {
  PrismaClient,
  AuditActionType,
  DemoStatus,
} from "../../generated/client.js"; // Adjust import path to your Prisma client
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

const normalizeDemoStatus = (raw: unknown): DemoStatus | undefined => {
  if (typeof raw !== "string") return undefined;
  const normalized = raw.trim().toUpperCase().replace(/[\s-]+/g, "_");
  if (normalized === "SCHEDULED") return DemoStatus.SCHEDULED;
  if (normalized === "COMPLETED") return DemoStatus.COMPLETED;
  if (normalized === "CANCELLED" || normalized === "CANCELED") return DemoStatus.CANCELLED;
  if (normalized === "NO_SHOW") return DemoStatus.NO_SHOW;
  if (normalized === "SUCCESS") return DemoStatus.SUCCESS;
  return undefined;
};

const logDemoActivity = async (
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
    console.error("Demo audit logging failed:", error);
  }
};

export const createDemo = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const { studentId, courseId, demoDate, status, notes } = req.body;

    if (!studentId || !courseId || !demoDate) {
      res.status(400).json({ message: "studentId, courseId, and demoDate are required" });
      return;
    }

    const parsedDate = new Date(demoDate);
    if (Number.isNaN(parsedDate.getTime())) {
      res.status(400).json({ message: "Invalid demoDate value" });
      return;
    }

    let resolvedStatus: DemoStatus = DemoStatus.SCHEDULED;
    if (status !== undefined) {
      const normalized = normalizeDemoStatus(status);
      if (!normalized) {
        res.status(400).json({
          message: "Invalid status. Allowed values: SCHEDULED, COMPLETED, CANCELLED, NO_SHOW, SUCCESS",
        });
        return;
      }
      resolvedStatus = normalized;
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

    const demo = await prisma.demo.create({
      data: {
        studentId: cleanStudentId,
        courseId: cleanCourseId,
        demoDate: parsedDate,
        status: resolvedStatus,
        notes: notes ?? null,
      },
      include: {
        student: true,
        course: true,
      },
    });

    await logDemoActivity(
      req,
      AuditActionType.CREATE,
      `Created demo ${demo.id} for student ${cleanStudentId} in course ${cleanCourseId} on ${parsedDate.toISOString()}`,
      userId
    );

    res.status(201).json({ data: demo });
  } catch (error: any) {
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
    console.error("createDemo error:", error);
    res.status(500).json({ message: "Failed to create demo" });
  }
};

export const getAllDemos = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const statusFilter = normalizeDemoStatus(req.query.status);

    const demos = await prisma.demo.findMany({
      ...(statusFilter ? { where: { status: statusFilter } } : {}),
      include: {
        student: true,
        course: true,
      },
      orderBy: { demoDate: "asc" },
    });

    await logDemoActivity(
      req,
      AuditActionType.READ,
      `Fetched all demos (count: ${demos.length})`,
      userId
    );

    res.status(200).json({ data: demos });
  } catch (error: any) {
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("getAllDemos error:", error);
    res.status(500).json({ message: "Failed to fetch demos" });
  }
};

export const getDemoById = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const demo = await prisma.demo.findUnique({
      where: { id },
      include: {
        student: true,
        course: true,
      },
    });

    if (!demo) {
      res.status(404).json({ message: "Demo not found" });
      return;
    }

    await logDemoActivity(
      req,
      AuditActionType.READ,
      `Fetched demo ${demo.id}`,
      userId
    );

    res.status(200).json({ data: demo });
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
    console.error("getDemoById error:", error);
    res.status(500).json({ message: "Failed to fetch demo" });
  }
};

export const updateDemo = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.demo.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Demo not found" });
      return;
    }

    const { studentId, courseId, demoDate, status, notes } = req.body;

    let parsedDate: Date | undefined;
    if (demoDate !== undefined) {
      parsedDate = new Date(demoDate);
      if (Number.isNaN(parsedDate.getTime())) {
        res.status(400).json({ message: "Invalid demoDate value" });
        return;
      }
    }

    let parsedStatus: DemoStatus | undefined;
    if (status !== undefined) {
      parsedStatus = normalizeDemoStatus(status);
      if (!parsedStatus) {
        res.status(400).json({
          message: "Invalid status. Allowed values: SCHEDULED, COMPLETED, CANCELLED, NO_SHOW, SUCCESS",
        });
        return;
      }
    }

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

    const updated = await prisma.demo.update({
      where: { id },
      data: {
        ...(studentId !== undefined && { studentId: String(studentId).trim() }),
        ...(courseId !== undefined && { courseId: String(courseId).trim() }),
        ...(parsedDate !== undefined && { demoDate: parsedDate }),
        ...(parsedStatus !== undefined && { status: parsedStatus }),
        ...(notes !== undefined && { notes }),
      },
      include: {
        student: true,
        course: true,
      },
    });

    await logDemoActivity(
      req,
      AuditActionType.UPDATE,
      `Updated demo ${updated.id} (status: ${updated.status})`,
      userId
    );

    res.status(200).json({ data: updated });
  } catch (error: any) {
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
    console.error("updateDemo error:", error);
    res.status(500).json({ message: "Failed to update demo" });
  }
};

export const deleteDemo = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.demo.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Demo not found" });
      return;
    }

    await prisma.demo.delete({
      where: { id },
    });

    await logDemoActivity(
      req,
      AuditActionType.DELETE,
      `Deleted demo ${id}`,
      userId
    );

    res.status(200).json({ message: "Demo deleted successfully" });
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
    console.error("deleteDemo error:", error);
    res.status(500).json({ message: "Failed to delete demo" });
  }
};

// Enroll the demo's student into the demo's course and set demo status to SUCCESS
export const enrollStudentFromDemo = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const demo = await prisma.demo.findUnique({
      where: { id },
      include: {
        student: true,
        course: true,
      },
    });

    if (!demo) {
      res.status(404).json({ message: "Demo not found" });
      return;
    }

    const result = await prisma.$transaction(async (tx) => {
      const existingEnrollment = await tx.studentCourse.findUnique({
        where: {
          studentId_courseId: {
            studentId: demo.studentId,
            courseId: demo.courseId,
          },
        },
        include: {
          student: true,
          course: true,
        },
      });

      const enrollment =
        existingEnrollment ??
        (await tx.studentCourse.create({
          data: {
            studentId: demo.studentId,
            courseId: demo.courseId,
            status: "ACTIVE",
          },
          include: {
            student: true,
            course: true,
          },
        }));

      const updatedDemo = await tx.demo.update({
        where: { id: demo.id },
        data: {
          status: DemoStatus.SUCCESS,
        },
        include: {
          student: true,
          course: true,
        },
      });

      return { enrollment, demo: updatedDemo };
    });

    await logDemoActivity(
      req,
      AuditActionType.UPDATE,
      `Enrolled student ${demo.studentId} in course ${demo.courseId} from demo ${demo.id} and marked demo as SUCCESS`,
      userId
    );

    res.status(200).json({ data: result });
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
    console.error("enrollStudentFromDemo error:", error);
    res.status(500).json({ message: "Failed to enroll student from demo" });
  }
};