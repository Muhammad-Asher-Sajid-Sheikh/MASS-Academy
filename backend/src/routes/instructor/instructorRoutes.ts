import { Router } from "express";
import {
  createInstructor,
  getAllInstructors,
  getInstructorById,
  updateInstructor,
  deleteInstructor,
} from "../../controller/instructor/instructorController"; // Adjust path to match your folder structure

const router = Router();

router.post("/", createInstructor);
router.get("/", getAllInstructors);
router.get("/:id", getInstructorById);
router.patch("/:id", updateInstructor); // Or router.put("/:id", updateInstructor)
router.delete("/:id", deleteInstructor);

export default router;