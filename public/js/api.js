'use strict';

async function apiRequest(path, options = {}) {
  const res = await fetch(path, { credentials: 'same-origin', ...options });
  let data = {};
  try {
    data = await res.json();
  } catch (err) {
    data = {};
  }
  if (!res.ok) {
    const error = new Error(data.error || `Ошибка запроса (${res.status})`);
    error.status = res.status;
    throw error;
  }
  return data;
}

function apiJson(path, method, body) {
  return apiRequest(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
}

const API = {
  meta: () => apiRequest('/api/meta'),
  me: () => apiRequest('/api/me'),
  login: (body) => apiJson('/api/login', 'POST', body),
  logout: () => apiJson('/api/logout', 'POST'),
  registerTeacher: (body) => apiJson('/api/register/teacher', 'POST', body),
  registerStudent: (body) => apiJson('/api/register/student', 'POST', body),

  teacherOverview: () => apiRequest('/api/teacher/overview'),
  teacherBadges: () => apiRequest('/api/teacher/badges'),
  teacherTeams: () => apiRequest('/api/teacher/teams'),
  teacherTeamCreate: (body) => apiJson('/api/teacher/teams', 'POST', body),
  teacherTeamUpdate: (id, body) => apiJson(`/api/teacher/teams/${id}`, 'PATCH', body),
  teacherTeamDelete: (id) => apiRequest(`/api/teacher/teams/${id}`, { method: 'DELETE' }),
  teacherStudents: (teamId) => apiRequest(`/api/teacher/students${teamId ? `?teamId=${encodeURIComponent(teamId)}` : ''}`),
  teacherStudent: (id) => apiRequest(`/api/teacher/students/${id}`),
  teacherDeleteStudent: (id) => apiRequest(`/api/teacher/students/${id}`, { method: 'DELETE' }),
  teacherTask: (date) => apiRequest(`/api/teacher/task?date=${encodeURIComponent(date)}`),
  teacherTaskSave: (body) => apiJson('/api/teacher/task', 'PUT', body),
  teacherTaskRefUpload: (id, file) => {
    const fd = new FormData();
    fd.append('video', file);
    return apiRequest(`/api/teacher/task-exercises/${id}/reference`, { method: 'POST', body: fd });
  },
  teacherTaskRefProfile: (id, body) => apiJson(`/api/teacher/task-exercises/${id}/reference-profile`, 'POST', body),
  teacherTasks: () => apiRequest('/api/teacher/tasks'),
  teacherReview: () => apiRequest('/api/teacher/review'),
  teacherReviewSubmit: (id, body) => apiJson(`/api/teacher/review/${id}`, 'POST', body),
  teacherShop: () => apiRequest('/api/teacher/shop'),
  teacherShopCreate: (body) => apiJson('/api/teacher/shop', 'POST', body),
  teacherShopUpdate: (id, body) => apiJson(`/api/teacher/shop/${id}`, 'PATCH', body),
  teacherShopDelete: (id) => apiRequest(`/api/teacher/shop/${id}`, { method: 'DELETE' }),
  teacherPurchaseResolve: (id, body) => apiJson(`/api/teacher/purchases/${id}`, 'POST', body),

  studentToday: () => apiRequest('/api/student/today'),
  studentSubmit: (formData) => apiRequest('/api/student/submissions', { method: 'POST', body: formData }),
  studentRanking: () => apiRequest('/api/student/ranking'),
  studentHistory: () => apiRequest('/api/student/history'),
  studentShop: () => apiRequest('/api/student/shop'),
  studentBuy: (id) => apiJson(`/api/student/shop/${id}/buy`, 'POST', {}),
  studentPurchases: () => apiRequest('/api/student/purchases'),
};
