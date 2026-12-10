
import { useEffect, useState } from "react";
import axios from "axios";
import { Star, Pencil, Trash2, X, Send } from "lucide-react";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:5000/api";

type Review = {
  id: number;
  customer_id: number;
  business_id: number;
  rating: number;
  review_text: string | null;
  customer_name: string;
  created_at: string;
  updated_at: string;
};

type ReviewData = {
  business: {
    id: number;
    name: string;
  };
  summary: {
    total_reviews: number;
    average_rating: number;
  };
  reviews: Review[];
};

type ReviewsPanelProps = {
  businessId: number;
  token: string;
  userId: number;
  userRole: string;
  onClose: () => void;
};

export default function ReviewsPanel({
  businessId,
  token,
  userId,
  userRole,
  onClose
}: ReviewsPanelProps) {
  const [data, setData] = useState<ReviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [rating, setRating] = useState(5);
  const [reviewText, setReviewText] = useState("");
  const [editingId, setEditingId] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  const authHeaders = {
    headers: {
      Authorization: `Bearer ${token}`
    }
  };

  const loadReviews = async () => {
    try {
      setLoading(true);
      setError("");

      const response = await axios.get<ReviewData>(
        `${API_URL}/reviews/business/${businessId}`
      );

      setData(response.data);
    } catch {
      setError("Unable to load reviews. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadReviews();
  }, [businessId]);

  const submitReview = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();

    if (userRole !== "CUSTOMER") {
      setError("Only customers can submit reviews.");
      return;
    }

    try {
      setSubmitting(true);
      setError("");
      setMessage("");

      if (editingId !== null) {
        await axios.put(
          `${API_URL}/reviews/${editingId}`,
          { rating, reviewText },
          authHeaders
        );

        setMessage("Review updated and sent for admin approval.");
      } else {
        await axios.post(
          `${API_URL}/reviews`,
          { businessId, rating, reviewText },
          authHeaders
        );

        setMessage("Review submitted. It will appear after admin approval.");
      }

      setRating(5);
      setReviewText("");
      setEditingId(null);
      await loadReviews();
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.message || "Unable to submit review.");
      } else {
        setError("Something went wrong. Please try again.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const startEditing = (review: Review) => {
    setEditingId(review.id);
    setRating(review.rating);
    setReviewText(review.review_text || "");
    setMessage("");
    setError("");
  };

  const deleteReview = async (reviewId: number) => {
    const confirmed = window.confirm(
      "Are you sure you want to delete this review?"
    );

    if (!confirmed) return;

    try {
      setError("");
      setMessage("");

      await axios.delete(
        `${API_URL}/reviews/${reviewId}`,
        authHeaders
      );

      setMessage("Review deleted successfully.");
      await loadReviews();
    } catch (err: unknown) {
      if (axios.isAxiosError(err)) {
        setError(err.response?.data?.message || "Unable to delete review.");
      } else {
        setError("Unable to delete review.");
      }
    }
  };

  const cancelEditing = () => {
    setEditingId(null);
    setRating(5);
    setReviewText("");
    setError("");
    setMessage("");
  };

  return (
    <div className="reviews-overlay" onClick={onClose}>
      <section
        className="reviews-panel"
        onClick={event => event.stopPropagation()}
      >
        <div className="reviews-header">
          <div>
            <span className="eyebrow">CUSTOMER FEEDBACK</span>
            <h2>{data?.business.name || "Business reviews"}</h2>
            <p>Ratings and experiences shared by customers.</p>
          </div>

          <button
            type="button"
            className="reviews-close"
            onClick={onClose}
            aria-label="Close reviews"
          >
            <X size={21} />
          </button>
        </div>

        {loading ? (
          <div className="reviews-empty">Loading reviews...</div>
        ) : (
          <>
            {userRole === "CUSTOMER" && (
              <form className="review-form" onSubmit={submitReview}>
                <h3>
                  {editingId !== null
                    ? "Edit your review"
                    : "Share your experience"}
                </h3>

                <label>Your rating</label>

                <div className="review-rating-input">
                  {[1, 2, 3, 4, 5].map(star => (
                    <button
                      type="button"
                      key={star}
                      className={
                        star <= rating
                          ? "rating-star active"
                          : "rating-star"
                      }
                      onClick={() => setRating(star)}
                      aria-label={`Rate ${star} out of 5`}
                    >
                      <Star
                        size={25}
                        fill={star <= rating ? "currentColor" : "none"}
                      />
                    </button>
                  ))}
                </div>

                <label htmlFor="review-text">Your feedback</label>

                <textarea
                  id="review-text"
                  value={reviewText}
                  onChange={event => setReviewText(event.target.value)}
                  placeholder="Tell others about your experience..."
                  maxLength={2000}
                  rows={4}
                />

                <div className="review-form-footer">
                  <span>{reviewText.length}/2000</span>

                  <div>
                    {editingId !== null && (
                      <button
                        type="button"
                        className="outline-button"
                        onClick={cancelEditing}
                      >
                        Cancel
                      </button>
                    )}

                    <button
                      type="submit"
                      className="primary-button"
                      disabled={submitting}
                    >
                      <Send size={15} />

                      {submitting
                        ? "Submitting..."
                        : editingId !== null
                          ? "Update review"
                          : "Submit review"}
                    </button>
                  </div>
                </div>
              </form>
            )}

            {message && (
              <div className="reviews-message">{message}</div>
            )}

            {error && (
              <div className="reviews-error">{error}</div>
            )}

            <div className="reviews-list">
              <h3>Customer reviews</h3>

              {!data?.reviews.length ? (
                <div className="reviews-empty">
                  No approved reviews yet. Be the first to share your
                  experience.
                </div>
              ) : (
                data.reviews.map(review => (
                  <article className="review-item" key={review.id}>
                    <div className="review-item-top">
                      <div className="review-avatar">
                        {review.customer_name?.charAt(0).toUpperCase() || "C"}
                      </div>

                      <div className="review-author">
                        <strong>{review.customer_name}</strong>
                        <span>
                          {new Date(review.created_at).toLocaleDateString()}
                        </span>
                      </div>

                      <div className="review-item-rating">
                        <Star size={14} fill="currentColor" />
                        {review.rating}/5
                      </div>
                    </div>

                    {review.review_text && (
                      <p className="review-content">
                        {review.review_text}
                      </p>
                    )}

                    {review.customer_id === userId &&
                      userRole === "CUSTOMER" && (
                        <div className="review-actions">
                          <button
                            type="button"
                            onClick={() => startEditing(review)}
                          >
                            <Pencil size={14} /> Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => void deleteReview(review.id)}
                          >
                            <Trash2 size={14} /> Delete
                          </button>
                        </div>
                      )}
                  </article>
                ))
              )}
            </div>
          </>
        )}
      </section>
    </div>
  );
}
