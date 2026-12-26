import { api } from "@/contracts/http";
import { projectPublicPet } from "@/contracts/public-pet";

export async function GET(_request: Request, context: RouteContext<"/api/matches/share/[petId]">) {
  const input = api.publicPet.request.safeParse({ params: await context.params, query: {}, body: undefined });
  if (!input.success) return Response.json({ code: "invalid_id", message: "Invalid pet ID" }, { status: 400 });
  const { pool } = await import("@/lib/db/client");
  const result = await pool.query(
    `SELECT id, name, species, general_area AS "generalArea", attributes, approved_flyer_text,
       ARRAY(SELECT id FROM photos WHERE pet_id = pets.id ORDER BY id) AS photos
     FROM pets WHERE id = $1 AND status = 'lost'`, [input.data.params.petId],
  );
  const pet = result.rows[0];
  if (!pet) return Response.json({ code: "not_found", message: "Lost pet not found" }, { status: 404 });
  return Response.json(projectPublicPet(pet, pet.photos, pet.approved_flyer_text));
}
