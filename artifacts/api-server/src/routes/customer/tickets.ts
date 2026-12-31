import { Router, type IRouter } from "express";
import { eq, and, desc } from "drizzle-orm";
import { db, ticketsTable } from "@workspace/db";
import {
  ListTicketsResponse,
  GetTicketParams,
  GetTicketResponse,
  CreateTicketBody,
  CreateTicketResponse,
} from "@workspace/api-zod";
import { getDemoCompanyId } from "../../lib/customer";

const router: IRouter = Router();

function mapTicket(t: typeof ticketsTable.$inferSelect) {
  return {
    id: t.id,
    ticketNumber: t.ticketNumber,
    subject: t.subject,
    description: t.description,
    category: t.category,
    priority: (t.priority ?? "normal") as "low" | "normal" | "high" | "urgent",
    status: (t.status ?? "open") as
      | "open"
      | "in_progress"
      | "waiting"
      | "resolved"
      | "closed",
    resolution: t.resolution,
    externalUrl: t.externalUrl,
    aibasHandled: t.aibasHandled ?? false,
    createdAt: (t.createdAt ?? new Date()).toISOString(),
    resolvedAt: t.resolvedAt?.toISOString() ?? null,
  };
}

router.get("/customer/tickets", async (_req, res): Promise<void> => {
  const companyId = await getDemoCompanyId();
  const tickets = await db
    .select()
    .from(ticketsTable)
    .where(eq(ticketsTable.companyId, companyId))
    .orderBy(desc(ticketsTable.createdAt));
  res.json(ListTicketsResponse.parse(tickets.map(mapTicket)));
});

router.get("/customer/tickets/:id", async (req, res): Promise<void> => {
  const params = GetTicketParams.safeParse(req.params);
  if (!params.success) {
    res.status(400).json({ error: params.error.message });
    return;
  }
  const companyId = await getDemoCompanyId();
  const [ticket] = await db
    .select()
    .from(ticketsTable)
    .where(
      and(
        eq(ticketsTable.id, params.data.id),
        eq(ticketsTable.companyId, companyId),
      ),
    );
  if (!ticket) {
    res.status(404).json({ error: "Ticket not found" });
    return;
  }
  res.json(GetTicketResponse.parse(mapTicket(ticket)));
});

router.post("/customer/tickets", async (req, res): Promise<void> => {
  const parsed = CreateTicketBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.message });
    return;
  }
  const companyId = await getDemoCompanyId();

  const now = new Date();
  const datePart = now.toISOString().slice(0, 10).replace(/-/g, "");
  const suffix = Math.floor(1000 + Math.random() * 9000);
  const ticketNumber = `TKT-${datePart}-${suffix}`;

  const [created] = await db
    .insert(ticketsTable)
    .values({
      ticketNumber,
      companyId,
      subject: parsed.data.subject,
      description: parsed.data.description ?? null,
      category: parsed.data.category ?? null,
      priority: parsed.data.priority ?? "normal",
      status: "open",
      aibasHandled: false,
    })
    .returning();

  res.status(201).json(CreateTicketResponse.parse(mapTicket(created)));
});

export default router;
