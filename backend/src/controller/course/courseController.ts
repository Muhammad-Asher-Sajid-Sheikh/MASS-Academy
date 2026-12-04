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

const logCourseActivity = async (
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
    console.error("Course audit logging failed:", error);
  }
};

export const createCourse = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const {
      title,
      code,
      description,
      level,
      durationText,
      fee,
      isPublished,
      instructorId,
    } = req.body;

    if (!title || !code || !instructorId) {
      res.status(400).json({ message: "title, code, and instructorId are required" });
      return;
    }

    const instructor = await prisma.instructor.findUnique({
      where: { id: String(instructorId).trim() },
    });

    if (!instructor) {
      res.status(404).json({ message: "Referenced instructor not found" });
      return;
    }

    const course = await prisma.course.create({
      data: {
        title: String(title).trim(),
        code: String(code).trim().toUpperCase(),
        description: description ?? null,
        level: level ?? null,
        durationText: durationText ?? null,
        fee: fee !== undefined && fee !== null ? fee : null,
        isPublished: typeof isPublished === "boolean" ? isPublished : false,
        instructorId: instructor.id,
      },
      include: {
        instructor: true,
      },
    });

    await logCourseActivity(
      req,
      AuditActionType.CREATE,
      `Created course ${course.id} (${course.code}) assigned to instructor ${instructor.id}`,
      userId
    );

    res.status(201).json({ data: course });
  } catch (error: any) {
    if (error?.code === "P2002") {
      res.status(409).json({ message: "A course with this code already exists" });
      return;
    }
    if (error?.code === "P2003") {
      res.status(400).json({ message: "Invalid instructorId foreign key reference" });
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
    console.error("createCourse error:", error);
    res.status(500).json({ message: "Failed to create course" });
  }
};

export const getAllCourses = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const courses = await prisma.course.findMany({
      include: {
        instructor: true,
      },
      orderBy: { createdAt: "desc" },
    });

    await logCourseActivity(
      req,
      AuditActionType.READ,
      `Fetched all courses (count: ${courses.length})`,
      userId
    );

    res.status(200).json({ data: courses });
  } catch (error: any) {
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("getAllCourses error:", error);
    res.status(500).json({ message: "Failed to fetch courses" });
  }
};

export const getCourseById = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const course = await prisma.course.findUnique({
      where: { id },
      include: {
        instructor: true,
      },
    });

    if (!course) {
      res.status(404).json({ message: "Course not found" });
      return;
    }

    await logCourseActivity(
      req,
      AuditActionType.READ,
      `Fetched course ${course.id}`,
      userId
    );

    res.status(200).json({ data: course });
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
    console.error("getCourseById error:", error);
    res.status(500).json({ message: "Failed to fetch course" });
  }
};

export const updateCourse = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.course.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Course not found" });
      return;
    }

    const {
      title,
      code,
      description,
      level,
      durationText,
      fee,
      isPublished,
      instructorId,
    } = req.body;

    if (instructorId !== undefined) {
      const targetInstructorId = String(instructorId).trim();
      const instructor = await prisma.instructor.findUnique({
        where: { id: targetInstructorId },
      });
      if (!instructor) {
        res.status(404).json({ message: "Referenced instructor not found" });
        return;
      }
    }

    const updated = await prisma.course.update({
      where: { id },
      data: {
        ...(title !== undefined && { title: String(title).trim() }),
        ...(code !== undefined && { code: String(code).trim().toUpperCase() }),
        ...(description !== undefined && { description }),
        ...(level !== undefined && { level }),
        ...(durationText !== undefined && { durationText }),
        ...(fee !== undefined && { fee }),
        ...(typeof isPublished === "boolean" && { isPublished }),
        ...(instructorId !== undefined && { instructorId: String(instructorId).trim() }),
      },
      include: {
        instructor: true,
      },
    });

    await logCourseActivity(
      req,
      AuditActionType.UPDATE,
      `Updated course ${updated.id}`,
      userId
    );

    res.status(200).json({ data: updated });
  } catch (error: any) {
    if (error?.code === "P2002") {
      res.status(409).json({ message: "A course with this code already exists" });
      return;
    }
    if (error?.code === "P2003") {
      res.status(400).json({ message: "Invalid instructorId foreign key reference" });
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
    console.error("updateCourse error:", error);
    res.status(500).json({ message: "Failed to update course" });
  }
};

export const deleteCourse = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.course.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Course not found" });
      return;
    }

    await prisma.course.delete({
      where: { id },
    });

    await logCourseActivity(
      req,
      AuditActionType.DELETE,
      `Deleted course ${id} (${existing.code})`,
      userId
    );

    res.status(200).json({ message: "Course deleted successfully" });
  } catch (error: any) {
    if (error?.code === "P2003") {
      res.status(409).json({ message: "Cannot delete course while dependent records exist" });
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
    console.error("deleteCourse error:", error);
    res.status(500).json({ message: "Failed to delete course" });
  }
};