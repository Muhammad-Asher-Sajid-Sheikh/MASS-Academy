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

// type AuditActionType = "CREATE" | "READ" | "UPDATE" | "DELETE" | string;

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

const logInstructorActivity = async (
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
    console.error("Instructor audit logging failed:", error);
  }
};


export const createInstructor = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const { firstName, lastName, email, phone, bio, department, title, avatarUrl, isActive } =
      req.body;

    if (!firstName || !lastName || !email) {
      res.status(400).json({ message: "firstName, lastName, and email are required" });
      return;
    }

    const instructor = await prisma.instructor.create({
      data: {
        firstName: String(firstName).trim(),
        lastName: String(lastName).trim(),
        email: String(email).trim().toLowerCase(),
        phone: phone ?? null,
        bio: bio ?? null,
        department: department ?? null,
        title: title ?? null,
        avatarUrl: avatarUrl ?? null,
        isActive: typeof isActive === "boolean" ? isActive : true,
      },
    });

    await logInstructorActivity(
      req,
      AuditActionType.CREATE,
      `Created instructor ${instructor.id} (${instructor.email})`,
      userId
    );

    res.status(201).json({ data: instructor });
  } catch (error: any) {
    if (error?.code === "P2002") {
      res.status(409).json({ message: "An instructor with this email already exists" });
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
    console.error("createInstructor error:", error);
    res.status(500).json({ message: "Failed to create instructor" });
  }
};

export const getAllInstructors = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);

    const instructors = await prisma.instructor.findMany({
      orderBy: { createdAt: "desc" },
    });

    await logInstructorActivity(
      req,
      "READ" as AuditActionType,
      `Fetched all instructors (count: ${instructors.length})`,
      userId
    );

    res.status(200).json({ data: instructors });
  } catch (error: any) {
    if (
      error?.message === "Access token is required" ||
      error?.message === "ACCESS_TOKEN_SECRET is not configured" ||
      error?.message === "User ID not found in access token"
    ) {
      res.status(401).json({ message: error.message });
      return;
    }
    console.error("getAllInstructors error:", error);
    res.status(500).json({ message: "Failed to fetch instructors" });
  }
};

export const getInstructorById = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const instructor = await prisma.instructor.findUnique({
      where: { id },
    });

    if (!instructor) {
      res.status(404).json({ message: "Instructor not found" });
      return;
    }

    await logInstructorActivity(
      req,
      "READ" as AuditActionType,
      `Fetched instructor ${instructor.id}`,
      userId
    );

    res.status(200).json({ data: instructor });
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
    console.error("getInstructorById error:", error);
    res.status(500).json({ message: "Failed to fetch instructor" });
  }
};

export const updateInstructor = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.instructor.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Instructor not found" });
      return;
    }

    const { firstName, lastName, email, phone, bio, department, title, avatarUrl, isActive } =
      req.body;

    const updated = await prisma.instructor.update({
      where: { id },
      data: {
        ...(firstName !== undefined && { firstName: String(firstName).trim() }),
        ...(lastName !== undefined && { lastName: String(lastName).trim() }),
        ...(email !== undefined && { email: String(email).trim().toLowerCase() }),
        ...(phone !== undefined && { phone }),
        ...(bio !== undefined && { bio }),
        ...(department !== undefined && { department }),
        ...(title !== undefined && { title }),
        ...(avatarUrl !== undefined && { avatarUrl }),
        ...(typeof isActive === "boolean" && { isActive }),
      },
    });

    await logInstructorActivity(
      req,
      "UPDATE" as AuditActionType,
      `Updated instructor ${updated.id}`,
      userId
    );

    res.status(200).json({ data: updated });
  } catch (error: any) {
    if (error?.code === "P2002") {
      res.status(409).json({ message: "An instructor with this email already exists" });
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
    console.error("updateInstructor error:", error);
    res.status(500).json({ message: "Failed to update instructor" });
  }
};

export const deleteInstructor = async (req: Request, res: Response): Promise<void> => {
  try {
    const token = getAccessToken(req);
    const userId = getUserId(token);
    const id = getParamId(req);

    const existing = await prisma.instructor.findUnique({ where: { id } });
    if (!existing) {
      res.status(404).json({ message: "Instructor not found" });
      return;
    }

    await prisma.instructor.delete({
      where: { id },
    });

    await logInstructorActivity(
      req,
      "DELETE" as AuditActionType,
      `Deleted instructor ${id} (${existing.email})`,
      userId
    );

    res.status(200).json({ message: "Instructor deleted successfully" });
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
    console.error("deleteInstructor error:", error);
    res.status(500).json({ message: "Failed to delete instructor" });
  }
};