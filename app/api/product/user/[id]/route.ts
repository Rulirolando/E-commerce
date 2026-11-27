import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { decrypt } from "@/lib/encryption";

export async function GET(
  req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    const product = await prisma.product.findMany({
      where: { ownerId: id, moderationStatus: "ACTIVE" },
      include: {
        review: true,
        owner: { select: { username: true, id: true } },
        variations: {
          include: {
            images: true,
            sizes: { select: { size: true, variationId: true } },
          },
        },
      },
    });

    if (!product) {
      return NextResponse.json(
        { error: "Produk tidak ditemukan" },
        { status: 404 },
      );
    }

    const processedProducts = product.map((item) => {
      const totalReviews = item.review.length;
      const sumRating = item.review.reduce((acc, rev) => acc + rev.rating, 0);
      const avgRating = totalReviews > 0 ? sumRating / totalReviews : 0;

      return {
        ...item,
        owner: item.owner
          ? {
              ...item.owner,
              username: item.owner.username ? decrypt(item.owner.username) : "",
            }
          : null,
        avgRating: parseFloat(avgRating.toFixed(1)),
        totalReviews: totalReviews,
      };
    });

    return NextResponse.json(processedProducts, { status: 200 });
  } catch (err) {
    console.error("Prisma Error:", err);
    return NextResponse.json(
      { error: "Terjadi kesalahan saat mengambil produk" },
      { status: 500 },
    );
  }
}
