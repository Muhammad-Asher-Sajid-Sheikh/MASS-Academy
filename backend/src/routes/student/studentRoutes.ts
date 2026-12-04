import { Router } from "express";
import {
  createStudent,
  getAllStudents,
  getStudentById,
  updateStudent,
  deleteStudent,
  convertLeadToStudent,
} from "../../controller/student/studentController"; // Adjust path to match your folder structure

const router = Router();

router.post("/convert-lead", convertLeadToStudent);
router.post("/", createStudent);
router.get("/", getAllStudents);
router.get("/:id", getStudentById);
router.patch("/:id", updateStudent);
router.delete("/:id", deleteStudent);

export default router;