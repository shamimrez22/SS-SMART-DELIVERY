import { useState, useEffect, useRef, type MouseEvent, type FormEvent } from 'react';
import { Check, Heart, Minus, Plus, Share2, ShoppingBag, Star, X, Zap } from 'lucide-react';
import type { Product } from '../../types';
import { trackFbViewContent } from '../../utils/facebookPixel';
import { formatBDT, getDiscountedPrice, parseProductVariants } from '../../utils/formatters';
import { getProductShareUrl } from '../../utils/scaledStore';
import { SafeImage } from '../common/SafeImage';

interface QuickViewModalProps {
  product: Product | null;
  isWishlisted: boolean;
  onClose: () => void;
  onAddToCart: (product: Product, quantity: number, variant?: string) => void;
  onDirectOrder?: (product: Product, quantity: number, variant?: string) => void;
  onToggleWishlist: (productId: string) => void;
  onAddReview: (productId: string, author: string, rating: number, comment: string) => void;
}

export function QuickViewModal({
  product,
  isWishlisted,
  onClose,
  onAddToCart,
  onDirectOrder,
  onToggleWishlist,
  onAddReview,
}: QuickViewModalProps) {
  const [selectedImage, setSelectedImage] = useState('');
  const [selectedVariant, setSelectedVariant] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [zoomOrigin, setZoomOrigin] = useState('50% 50%');
  const [isZooming, setIsZooming] = useState(false);

  const [reviewAuthor, setReviewAuthor] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [reviewComment, setReviewComment] = useState('');
  const [reviewSubmitted, setReviewSubmitted] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const trackedIdRef = useRef<string | null>(null);

  useEffect(() => {
    if (product) {
      setSelectedImage(product.image);
      setSelectedVariant(parseProductVariants(product.variants)[0] || '');
      setQuantity(1);
      setReviewSubmitted(false);
      setLinkCopied(false);
      if (trackedIdRef.current !== product.id) {
        trackedIdRef.current = product.id;
        trackFbViewContent({
          id: product.id,
          name: product.name,
          price: getDiscountedPrice(product.price, product.discountPercent, product.salePrice),
          category: product.category,
        });
      }
    } else {
      trackedIdRef.current = null;
    }
  }, [product]);

  if (!product) return null;

  const handleCopyProductLink = async () => {
    try {
      await navigator.clipboard.writeText(getProductShareUrl(product.sku));
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 1800);
    } catch {
      setLinkCopied(false);
    }
  };

  const images = [
    ...(product.image ? [product.image] : []),
    ...(Array.isArray(product.gallery)
      ? product.gallery.filter((url) => url && url !== product.image)
      : []),
  ];
  const finalPrice = getDiscountedPrice(product.price, product.discountPercent, product.salePrice);
  const hasDiscount = finalPrice < product.price && product.price > 0;
  const displayDiscountPercent = hasDiscount
    ? Math.max(1, Math.min(90, Math.round(((product.price - finalPrice) / product.price) * 100)))
    : 0;
  const outOfStock = product.stock <= 0;

  const handleMouseMove = (e: MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * 100;
    const y = ((e.clientY - rect.top) / rect.height) * 100;
    setZoomOrigin(`${x}% ${y}%`);
  };

  const handleSubmitReview = (e: FormEvent) => {
    e.preventDefault();
    if (!reviewAuthor.trim() || !reviewComment.trim()) return;
    onAddReview(product.id, reviewAuthor.trim(), reviewRating, reviewComment.trim());
    setReviewAuthor('');
    setReviewComment('');
    setReviewRating(5);
    setReviewSubmitted(true);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-black/65 sm:backdrop-blur-[2px] overflow-y-auto overscroll-contain"
      role="dialog"
      aria-modal="true"
      aria-labelledby="quick-view-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-5xl max-h-[92vh] overflow-y-auto overscroll-contain bg-white border border-gray-200 rounded-md shadow-2xl relative my-auto"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="CLOSE"
          className="sticky top-3 float-right mr-3 mt-3 z-20 w-9 h-9 rounded-sm border border-gray-200 bg-white hover:bg-[#F26522] hover:text-white hover:border-[#F26522] flex items-center justify-center transition-colors cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="p-5 sm:p-8 clear-both">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            {/* Image Gallery with Hover Zoom */}
            <div className="lg:col-span-6 space-y-3">
              <div
                className="aspect-[4/3] w-full overflow-hidden rounded-sm border border-gray-200 bg-white relative cursor-zoom-in p-2"
                onMouseEnter={() => setIsZooming(true)}
                onMouseLeave={() => setIsZooming(false)}
                onMouseMove={handleMouseMove}
              >
                <div
                  className="w-full h-full transition-transform duration-150 flex items-center justify-center"
                  style={{
                    transform: isZooming ? 'scale(1.85)' : 'scale(1)',
                    transformOrigin: zoomOrigin,
                  }}
                >
                  <SafeImage
                    src={selectedImage || product.image}
                    alt={product.name}
                    className="w-full h-full object-contain"
                  />
                </div>
              </div>
              <p className="text-[11px] font-semibold text-gray-500">HOVER OVER IMAGE TO ZOOM IN</p>

              {images.length > 1 && (
                <div className="flex items-center gap-2 overflow-x-auto pb-1">
                  {images.map((img, idx) => (
                    <button
                      key={`${img}-${idx}`}
                      type="button"
                      onClick={() => setSelectedImage(img)}
                      className={`w-16 h-16 shrink-0 rounded-sm border-2 overflow-hidden cursor-pointer bg-white p-0.5 ${
                        selectedImage === img
                          ? 'border-[#F26522]'
                          : 'border-gray-200 opacity-75 hover:opacity-100'
                      }`}
                    >
                      <SafeImage src={img} alt={`${product.name} ${idx + 1}`} className="w-full h-full object-contain" />
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Product Details */}
            <div className="lg:col-span-6 flex flex-col justify-between gap-6">
              <div className="space-y-4">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-gray-500">
                  <span className="font-extrabold text-[#F26522]">{product.category}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{product.sku}</span>
                  <span aria-hidden="true">·</span>
                  <span className={outOfStock ? 'text-red-600' : 'text-emerald-700'}>
                    {outOfStock ? 'OUT OF STOCK' : `IN STOCK (${product.stock} PCS)`}
                  </span>
                </div>

                <h2
                  id="quick-view-title"
                  className="text-2xl sm:text-3xl font-extrabold text-[#0B1E40] leading-tight"
                >
                  {product.name}
                </h2>

                <div className="flex items-baseline gap-3 pt-1">
                  <span className="text-3xl font-black text-[#F26522] tabular-nums">
                    {formatBDT(finalPrice)}
                  </span>
                  {hasDiscount && (
                    <>
                      <span className="text-base text-gray-400 line-through tabular-nums">
                        {formatBDT(product.price)}
                      </span>
                      {displayDiscountPercent > 0 && (
                        <span className="px-1.5 py-0.5 bg-[#F26522] text-white rounded-xs text-[11px] font-extrabold">
                          -{displayDiscountPercent}%
                        </span>
                      )}
                    </>
                  )}
                </div>

                <p className="text-sm text-gray-700 leading-relaxed">{product.description}</p>

                <div className="grid grid-cols-2 gap-3 py-3 border-y border-gray-200 text-xs">
                  {product.origin && (
                    <div>
                      <div className="text-gray-500 font-bold">ORIGIN</div>
                      <div className="font-extrabold text-[#0B1E40] mt-0.5">{product.origin}</div>
                    </div>
                  )}
                  {product.material && (
                    <div>
                      <div className="text-gray-500 font-bold">MATERIAL</div>
                      <div className="font-extrabold text-[#0B1E40] mt-0.5">{product.material}</div>
                    </div>
                  )}
                  {product.unit && (
                    <div>
                      <div className="text-gray-500 font-bold">SIZE / UNIT</div>
                      <div className="font-extrabold text-[#0B1E40] mt-0.5">{product.unit}</div>
                    </div>
                  )}
                  <div>
                    <div className="text-gray-500 font-bold">RATING</div>
                    <div className="font-extrabold text-[#0B1E40] mt-0.5 flex items-center gap-1 tabular-nums">
                      <Star className="w-3.5 h-3.5 fill-[#F26522] text-[#F26522]" />
                      <span>{product.rating}</span>
                      <span className="text-gray-500 font-semibold">
                        ({product.reviews.length} REVIEWS)
                      </span>
                    </div>
                  </div>
                </div>

                {(() => {
                  const availableVariants = parseProductVariants(product.variants);
                  if (availableVariants.length === 0) return null;
                  return (
                    <div className="space-y-2">
                      <div className="text-xs font-extrabold text-[#0B1E40]">SELECT VARIANT</div>
                      <div className="flex flex-wrap gap-2">
                        {availableVariants.map((variant) => (
                          <button
                            key={variant}
                            type="button"
                            onClick={() => setSelectedVariant(variant)}
                            className={`px-3 py-1.5 text-xs font-bold border rounded-sm transition-colors cursor-pointer ${
                              selectedVariant === variant
                                ? 'border-[#F26522] bg-[#F26522] text-white'
                                : 'border-gray-300 bg-gray-50 text-[#0B1E40] hover:border-[#F26522]'
                            }`}
                          >
                            {variant}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })()}

                {product.careInstructions && (
                  <p className="text-xs text-gray-600 bg-gray-50 p-3 border border-gray-200 rounded-sm">
                    <strong className="text-[#0B1E40]">CARE: </strong>
                    {product.careInstructions}
                  </p>
                )}
              </div>

              {/* Action Row */}
              <div className="space-y-2.5 pt-2">
                <div className="flex items-center gap-2.5">
                  <div className="inline-flex items-center border border-gray-300 rounded-sm bg-gray-50 shrink-0">
                    <button
                      type="button"
                      aria-label="DECREASE QUANTITY"
                      onClick={() => setQuantity((q) => Math.max(1, q - 1))}
                      className="w-10 h-11 flex items-center justify-center hover:bg-gray-200 cursor-pointer"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span className="w-10 text-center font-mono text-sm font-bold tabular-nums">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      aria-label="INCREASE QUANTITY"
                      onClick={() => setQuantity((q) => Math.min(Math.max(1, product.stock), q + 1))}
                      className="w-10 h-11 flex items-center justify-center hover:bg-gray-200 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={outOfStock}
                    onClick={() => {
                      onAddToCart(product, quantity, selectedVariant || undefined);
                      onClose();
                    }}
                    className="flex-1 h-11 inline-flex items-center justify-center gap-2 bg-[#0B1E40] text-white rounded-sm font-extrabold text-sm hover:bg-[#162F5E] disabled:bg-gray-300 disabled:cursor-not-allowed transition-colors cursor-pointer"
                  >
                    <ShoppingBag className="w-4 h-4" />
                    <span>{outOfStock ? 'OUT OF STOCK' : 'ADD TO CART'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleWishlist(product.id)}
                    aria-label="ADD TO WISHLIST"
                    className={`w-11 h-11 border rounded-sm flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      isWishlisted
                        ? 'bg-[#F26522] border-[#F26522] text-white'
                        : 'bg-white border-gray-300 text-[#0B1E40] hover:border-[#F26522] hover:text-[#F26522]'
                    }`}
                  >
                    <Heart className="w-4 h-4" fill={isWishlisted ? 'currentColor' : 'none'} />
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyProductLink}
                    title="COPY PRODUCT LINK"
                    aria-label="COPY PRODUCT LINK"
                    className={`w-11 h-11 border rounded-sm flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      linkCopied
                        ? 'bg-[#007562] border-[#007562] text-white'
                        : 'bg-white border-gray-300 text-[#0B1E40] hover:border-[#007562] hover:text-[#007562]'
                    }`}
                  >
                    {linkCopied ? <Check className="w-4 h-4" /> : <Share2 className="w-4 h-4" />}
                  </button>
                </div>

                {onDirectOrder && !outOfStock && (
                  <button
                    type="button"
                    onClick={() => {
                      onDirectOrder(product, quantity, selectedVariant || undefined);
                      onClose();
                    }}
                    className="w-full h-11 inline-flex items-center justify-center gap-2 bg-[#F26522] text-white rounded-sm font-extrabold text-sm hover:bg-[#D95316] transition-colors cursor-pointer shadow-xs"
                  >
                    <Zap className="w-4 h-4" />
                    <span>ORDER NOW — CASH ON DELIVERY</span>
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Reviews Section */}
          <div className="mt-10 pt-8 border-t border-gray-200 grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-7 space-y-4">
              <h3 className="text-xl font-extrabold text-[#0B1E40]">
                CUSTOMER REVIEWS ({product.reviews.length})
              </h3>
              {product.reviews.length === 0 ? (
                <p className="text-sm text-gray-500">NO REVIEWS YET. BE THE FIRST TO REVIEW.</p>
              ) : (
                <div className="space-y-4">
                  {product.reviews.map((rev) => (
                    <div key={rev.id} className="bg-gray-50 border border-gray-200 rounded-sm p-4">
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-sm font-bold text-[#0B1E40]">{rev.author}</span>
                        <span className="text-xs text-gray-500 font-mono">{rev.date}</span>
                      </div>
                      <div className="flex items-center gap-0.5 mb-2">
                        {Array.from({ length: 5 }).map((_, i) => (
                          <Star
                            key={i}
                            className={`w-3.5 h-3.5 ${
                              i < rev.rating ? 'fill-[#F26522] text-[#F26522]' : 'text-gray-300'
                            }`}
                          />
                        ))}
                      </div>
                      <p className="text-sm text-gray-700 leading-relaxed">{rev.comment}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <form
              onSubmit={handleSubmitReview}
              className="lg:col-span-5 space-y-3 bg-gray-50 border border-gray-200 rounded-sm p-5"
            >
              <h4 className="text-lg font-extrabold text-[#0B1E40]">WRITE A REVIEW</h4>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">YOUR NAME</label>
                <input
                  type="text"
                  required
                  value={reviewAuthor}
                  onChange={(e) => setReviewAuthor(e.target.value)}
                  placeholder="E.G. TANIA ISLAM"
                  className="w-full px-3 py-2 bg-white border border-gray-300 rounded-sm text-sm focus:border-[#F26522] focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">RATING</label>
                <div className="flex items-center gap-1">
                  {[1, 2, 3, 4, 5].map((num) => (
                    <button
                      key={num}
                      type="button"
                      onClick={() => setReviewRating(num)}
                      className="p-1 cursor-pointer"
                      aria-label={`${num} STARS`}
                    >
                      <Star
                        className={`w-5 h-5 ${
                          num <= reviewRating ? 'fill-[#F26522] text-[#F26522]' : 'text-gray-300'
                        }`}
                      />
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">COMMENT</label>
                <textarea
                  required
                  rows={3}
                  value={reviewComment}
                  onChange={(e) => setReviewComment(e.target.value)}
                  placeholder="SHARE YOUR FEEDBACK ON PRODUCT QUALITY..."
                  className="w-full px-3 py-2 bg-white border border-gray-300 rounded-sm text-sm focus:border-[#F26522] focus:outline-none resize-none"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2.5 bg-[#0B1E40] text-white rounded-sm text-sm font-extrabold hover:bg-[#F26522] transition-colors cursor-pointer"
              >
                SUBMIT REVIEW
              </button>
              {reviewSubmitted && (
                <p className="text-xs font-bold text-[#007562]">
                  THANK YOU! YOUR REVIEW HAS BEEN ADDED.
                </p>
              )}
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
