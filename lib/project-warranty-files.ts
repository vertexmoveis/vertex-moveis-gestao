import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/db'
import { projectFileExpiryDate, type ProjectFileSecurityStatus } from '@/lib/project-file-security'
import type { WarrantyUploadGrant } from '@/lib/project-warranty-upload'

type UploadScope = Pick<WarrantyUploadGrant, 'accessId' | 'projectId'>

export function findWarrantyUploadAccess(
  db: Prisma.TransactionClient,
  tokenHash: string,
  ticketId: string,
  scope?: UploadScope,
) {
  return db.projectPortalAccess.findFirst({
    where: {
      ...(scope ? { id: scope.accessId, projectId: scope.projectId } : {}),
      tokenHash,
      revokedAt: null,
      OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
      project: { archivedAt: null, warrantyTickets: { some: { id: ticketId } } },
    },
    select: { id: true, projectId: true },
  })
}

type PhotoRecord = {
  url: string
  size: number
  status: ProjectFileSecurityStatus
  details: string
}

export async function recordWarrantyPhoto(grant: WarrantyUploadGrant, tokenHash: string, photo: PhotoRecord) {
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT "id" FROM "Project" WHERE "id" = ${grant.projectId} FOR NO KEY UPDATE`
    await tx.$queryRaw`SELECT "id" FROM "ProjectPortalAccess" WHERE "id" = ${grant.accessId} FOR UPDATE`
    await tx.$queryRaw`SELECT "id" FROM "WarrantyTicket" WHERE "id" = ${grant.ticketId} FOR NO KEY UPDATE`
    if (grant.expiresAt <= Date.now() || !await findWarrantyUploadAccess(tx, tokenHash, grant.ticketId, grant)) {
      return { outcome: 'unauthorized' } as const
    }

    const scope = { projectId: grant.projectId, warrantyTicketId: grant.ticketId, category: 'WARRANTY' }
    const key = { projectId_url: { projectId: grant.projectId, url: photo.url } }
    const select = { id: true, warrantyTicketId: true, category: true, securityStatus: true } as const
    const data = {
      size: photo.size,
      securityStatus: photo.status,
      securityDetails: photo.details,
      securityCheckedAt: new Date(),
    }
    const created = await tx.projectFile.createMany({
      data: [{ ...scope, ...data, name: grant.name, type: grant.contentType, url: photo.url, expiresAt: projectFileExpiryDate() }],
      skipDuplicates: true,
    })
    let file = await tx.projectFile.findUnique({ where: key, select })
    if (!file || file.category !== scope.category || file.warrantyTicketId !== grant.ticketId) {
      return { outcome: 'conflict' } as const
    }

    if (created.count) {
      await tx.timelineEvent.create({
        data: {
          projectId: grant.projectId,
          event: 'Arquivo adicionado',
          description: `Assistência e garantia: ${grant.name}`,
        },
      })
    } else if (file.securityStatus === 'PENDING' || file.securityStatus === 'ERROR') {
      await tx.projectFile.updateMany({
        where: { id: file.id, ...scope, securityStatus: { in: ['PENDING', 'ERROR'] } },
        data,
      })
      file = await tx.projectFile.findUniqueOrThrow({ where: { id: file.id }, select })
    }
    return { outcome: 'saved', id: file.id, status: file.securityStatus, created: created.count === 1 } as const
  })
}
