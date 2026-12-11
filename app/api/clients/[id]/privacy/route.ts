import { NextRequest, NextResponse } from 'next/server'
import { z } from 'zod'
import { prisma } from '@/lib/db'
import { clientWhereForUser } from '@/lib/client-access'
import { badRequest, forbidden, requireAuth, requireRole } from '@/lib/security'

const privateHeaders = { 'Cache-Control': 'private, no-store' }

export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireAuth()
  if (!auth.ok) return auth.response
  const { id } = await params
  const where = clientWhereForUser(auth.user, { id })
  if (req.nextUrl.searchParams.get('export') === '1') {
    if (auth.user.role !== 'ADMIN') return forbidden()

    const client = await prisma.client.findFirst({
      where,
      select: {
        id: true,
        name: true,
        document: true,
        phone: true,
        whatsapp: true,
        email: true,
        address: true,
        street: true,
        number: true,
        neighborhood: true,
        city: true,
        state: true,
        zipCode: true,
        createdAt: true,
        updatedAt: true,
        projects: {
          where: { archivedAt: null },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            name: true,
            room: true,
            status: true,
            startDate: true,
            estimatedEndDate: true,
            actualEndDate: true,
            value: true,
            paymentMethod: true,
            payments: {
              orderBy: { dueDate: 'asc' },
              select: { type: true, installmentNumber: true, amount: true, dueDate: true, paidAt: true, paymentMethod: true },
            },
            environments: {
              orderBy: { position: 'asc' },
              select: { name: true, status: true },
            },
          },
        },
        quotes: {
          where: { archivedAt: null },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            number: true,
            title: true,
            variationName: true,
            status: true,
            total: true,
            validUntil: true,
            sentAt: true,
            approvedAt: true,
            customerNotes: true,
            items: {
              orderBy: { position: 'asc' },
              select: {
                environment: true,
                environmentName: true,
                description: true,
                furnitureType: true,
                furnitureModel: true,
                material: true,
                finish: true,
                width: true,
                height: true,
                depth: true,
                accessories: true,
                quantity: true,
                unitPrice: true,
                total: true,
              },
            },
          },
        },
        quoteRequests: {
          orderBy: { createdAt: 'asc' },
          select: { title: true, briefing: true, environments: true, status: true, desiredDeliveryDate: true, receivedAt: true },
        },
      },
    })
    if (!client) return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 })

    return new NextResponse(JSON.stringify(client, null, 2), {
      headers: {
        ...privateHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="dados-cliente-${encodeURIComponent(client.id)}.json"`,
      },
    })
  }

  const client = await prisma.client.findFirst({ where, select: { id: true } })
  if (!client) return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 })
  const requests = await prisma.privacyRequest.findMany({
    where: { clientId: id, ...(auth.user.role === 'ADMIN' ? {} : { createdById: auth.user.id }) },
    include: { createdBy: { select: { id: true, name: true } } },
    orderBy: { createdAt: 'desc' },
    take: 50,
  })
  return NextResponse.json(requests, { headers: privateHeaders })
}

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(['ADMIN', 'MANAGER'])
  if (!auth.ok) return auth.response
  const { id } = await params
  const parsed = z.object({
    type: z.enum(['EXPORT', 'CORRECTION', 'ANONYMIZE', 'DELETE']),
    notes: z.string().trim().min(3).max(1000),
  }).strict().safeParse(await req.json().catch(() => null))
  if (!parsed.success) return badRequest(parsed.error.issues[0]?.message || 'Solicitação inválida.')
  const client = await prisma.client.findFirst({ where: clientWhereForUser(auth.user, { id }), select: { id: true } })
  if (!client) return NextResponse.json({ error: 'Cliente não encontrado.' }, { status: 404 })
  const request = await prisma.privacyRequest.create({ data: { clientId: id, createdById: auth.user.id, ...parsed.data }, include: { createdBy: { select: { id: true, name: true } } } })
  return NextResponse.json(request, { status: 201 })
}

export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireRole(['ADMIN'])
  if (!auth.ok) return auth.response
  const { id } = await params
  const parsed = z.object({ requestId: z.string().min(1), status: z.enum(['OPEN', 'IN_PROGRESS', 'COMPLETED', 'REJECTED']) }).strict().safeParse(await req.json().catch(() => null))
  if (!parsed.success) return badRequest()
  const result = await prisma.privacyRequest.updateMany({
    where: { id: parsed.data.requestId, clientId: id },
    data: { status: parsed.data.status, completedAt: parsed.data.status === 'COMPLETED' ? new Date() : null },
  })
  return NextResponse.json({ updated: result.count })
}
