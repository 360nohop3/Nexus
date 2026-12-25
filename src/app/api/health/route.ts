import {sql} from 'drizzle-orm';
// Intentionally unauthenticated: this probe calls no provider, spends no
// money and uses no token. Every other API route sits behind allowed().
export const dynamic='force-dynamic';
export async function GET(){
  try {
    if(process.env.DATABASE_URL){const {db}=await import('@/db'); await db.execute(sql`select 1`)}
    return Response.json({ok:true});
  } catch {return Response.json({ok:false},{status:500});}
}
