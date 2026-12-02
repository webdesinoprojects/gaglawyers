import API_BASE_URL from '../config/api';

// Messages for responses that do not come from our Express API (they are HTML
// pages from the nginx proxy in front of it), so there is no JSON message to show.
const NON_JSON_MESSAGES = {
  413: 'This image is too large for the server to accept. Please use a smaller image (under 5 MB).',
  502: 'The server is temporarily unavailable. Please try again in a minute.',
  503: 'The server is temporarily unavailable. Please try again in a minute.',
  504: 'The server took too long to respond. Please try again, or use a smaller image.',
};

/**
 * Uploads one image to POST /api/cloudinary/upload.
 * Always resolves: { ok: true, url, publicId } or { ok: false, message, status }.
 */
export const uploadImage = async (file) => {
  const formData = new FormData();
  formData.append('image', file);

  let response;
  try {
    response = await fetch(`${API_BASE_URL}/api/cloudinary/upload`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${localStorage.getItem('adminToken')}`,
      },
      body: formData,
    });
  } catch (err) {
    console.error('Upload request failed:', err);
    return {
      ok: false,
      status: 0,
      message: 'Could not reach the server. Check your internet connection and try again.',
    };
  }

  let data = null;
  try {
    data = await response.json();
  } catch {
    // Not JSON: the request was answered by the proxy, not the API.
    console.error(`Upload failed with a non-JSON response (HTTP ${response.status})`);
    return {
      ok: false,
      status: response.status,
      message: NON_JSON_MESSAGES[response.status]
        || `Upload failed (HTTP ${response.status}). Please try again.`,
    };
  }

  if (response.status === 401) {
    return { ok: false, status: 401, message: 'Session expired. Please logout and login again.' };
  }

  if (response.ok && data?.success) {
    return { ok: true, url: data.data.url, publicId: data.data.publicId };
  }

  return {
    ok: false,
    status: response.status,
    message: data?.message || `Upload failed (HTTP ${response.status}).`,
  };
};

export default uploadImage;
