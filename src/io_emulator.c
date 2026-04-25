#include <stdint.h>

#define MAX_DEVICES 16
#define MAX_EVENTS 128
#define MIN_LATENCY 1
#define MAX_LATENCY 999

#define STATUS_SUCCESS 0
#define STATUS_FAULT 1

typedef struct {
    int used;
    int id;
    int kind;
    int latency;
    int busy;
    int total_requests;
    int completed_requests;
    int failed_requests;
    int interrupts_raised;
} Device;

typedef struct {
    int used;
    int seq;
    int ready_at;
    int irq;
    int device_id;
    int operation;
    int bytes;
    int priority;
    int status;
} InterruptEvent;

static Device g_devices[MAX_DEVICES];
static InterruptEvent g_events[MAX_EVENTS];

static int g_clock = 0;
static int g_next_seq = 1;
static uint32_t g_rng_state = 1;
static int g_total_interrupts_handled = 0;
static InterruptEvent g_last_interrupt;
static int g_last_interrupt_valid = 0;
static int g_last_error = 0;

static uint32_t next_rand(void) {
    g_rng_state = g_rng_state * 1664525u + 1013904223u;
    return g_rng_state;
}

static int clamp_int(int value, int min_value, int max_value) {
    if (value < min_value) {
        return min_value;
    }
    if (value > max_value) {
        return max_value;
    }
    return value;
}

static int find_device_slot(int device_id) {
    int i;
    for (i = 0; i < MAX_DEVICES; ++i) {
        if (g_devices[i].used && g_devices[i].id == device_id) {
            return i;
        }
    }
    return -1;
}

static int find_free_device_slot(void) {
    int i;
    for (i = 0; i < MAX_DEVICES; ++i) {
        if (!g_devices[i].used) {
            return i;
        }
    }
    return -1;
}

static int find_free_event_slot(void) {
    int i;
    for (i = 0; i < MAX_EVENTS; ++i) {
        if (!g_events[i].used) {
            return i;
        }
    }
    return -1;
}

static int count_pending_events(void) {
    int i;
    int count = 0;
    for (i = 0; i < MAX_EVENTS; ++i) {
        if (g_events[i].used) {
            count += 1;
        }
    }
    return count;
}

static int count_ready_events(void) {
    int i;
    int count = 0;
    for (i = 0; i < MAX_EVENTS; ++i) {
        if (g_events[i].used && g_events[i].ready_at <= g_clock) {
            count += 1;
        }
    }
    return count;
}

static int earliest_event_time(void) {
    int i;
    int min_time = -1;
    for (i = 0; i < MAX_EVENTS; ++i) {
        if (!g_events[i].used) {
            continue;
        }
        if (min_time < 0 || g_events[i].ready_at < min_time) {
            min_time = g_events[i].ready_at;
        }
    }
    return min_time;
}

static int pick_ready_event_slot(void) {
    int i;
    int best = -1;

    for (i = 0; i < MAX_EVENTS; ++i) {
        if (!g_events[i].used || g_events[i].ready_at > g_clock) {
            continue;
        }

        if (best < 0) {
            best = i;
            continue;
        }

        if (g_events[i].priority > g_events[best].priority) {
            best = i;
            continue;
        }

        if (g_events[i].priority == g_events[best].priority &&
            g_events[i].ready_at < g_events[best].ready_at) {
            best = i;
            continue;
        }

        if (g_events[i].priority == g_events[best].priority &&
            g_events[i].ready_at == g_events[best].ready_at &&
            g_events[i].seq < g_events[best].seq) {
            best = i;
        }
    }

    return best;
}

void os_init(int seed) {
    int i;

    for (i = 0; i < MAX_DEVICES; ++i) {
        g_devices[i].used = 0;
        g_devices[i].id = -1;
        g_devices[i].kind = 0;
        g_devices[i].latency = 0;
        g_devices[i].busy = 0;
        g_devices[i].total_requests = 0;
        g_devices[i].completed_requests = 0;
        g_devices[i].failed_requests = 0;
        g_devices[i].interrupts_raised = 0;
    }

    for (i = 0; i < MAX_EVENTS; ++i) {
        g_events[i].used = 0;
        g_events[i].seq = 0;
        g_events[i].ready_at = 0;
        g_events[i].irq = 0;
        g_events[i].device_id = 0;
        g_events[i].operation = 0;
        g_events[i].bytes = 0;
        g_events[i].priority = 0;
        g_events[i].status = STATUS_SUCCESS;
    }

    g_clock = 0;
    g_next_seq = 1;
    g_rng_state = (seed == 0) ? 1u : (uint32_t)seed;
    g_total_interrupts_handled = 0;
    g_last_interrupt_valid = 0;
    g_last_error = 0;
}

int register_device(int device_id, int kind, int latency) {
    int slot;

    if (device_id <= 0) {
        g_last_error = 10;
        return -10;
    }

    if (kind < 1 || kind > 6) {
        g_last_error = 11;
        return -11;
    }

    if (latency < MIN_LATENCY || latency > MAX_LATENCY) {
        g_last_error = 12;
        return -12;
    }

    if (find_device_slot(device_id) >= 0) {
        g_last_error = 13;
        return -13;
    }

    slot = find_free_device_slot();
    if (slot < 0) {
        g_last_error = 14;
        return -14;
    }

    g_devices[slot].used = 1;
    g_devices[slot].id = device_id;
    g_devices[slot].kind = kind;
    g_devices[slot].latency = latency;
    g_devices[slot].busy = 0;
    g_devices[slot].total_requests = 0;
    g_devices[slot].completed_requests = 0;
    g_devices[slot].failed_requests = 0;
    g_devices[slot].interrupts_raised = 0;

    g_last_error = 0;
    return 0;
}

int unregister_device(int device_id) {
    int i;
    int slot = find_device_slot(device_id);

    if (slot < 0) {
        g_last_error = 20;
        return -20;
    }

    g_devices[slot].used = 0;
    g_devices[slot].id = -1;

    for (i = 0; i < MAX_EVENTS; ++i) {
        if (g_events[i].used && g_events[i].device_id == device_id) {
            g_events[i].used = 0;
        }
    }

    g_last_error = 0;
    return 0;
}

int submit_io_request(int device_id, int operation, int bytes, int priority) {
    int slot;
    int event_slot;
    int jitter;
    int status;
    int irq;

    if (bytes <= 0) {
        g_last_error = 30;
        return -30;
    }

    if (operation < 1 || operation > 5) {
        g_last_error = 31;
        return -31;
    }

    slot = find_device_slot(device_id);
    if (slot < 0) {
        g_last_error = 32;
        return -32;
    }

    event_slot = find_free_event_slot();
    if (event_slot < 0) {
        g_last_error = 33;
        return -33;
    }

    jitter = (int)(next_rand() % 7u);
    status = ((int)(next_rand() % 100u) < 88) ? STATUS_SUCCESS : STATUS_FAULT;
    irq = 32 + (device_id & 15);

    g_events[event_slot].used = 1;
    g_events[event_slot].seq = g_next_seq;
    g_events[event_slot].ready_at = g_clock + g_devices[slot].latency + jitter + 1;
    g_events[event_slot].irq = irq;
    g_events[event_slot].device_id = device_id;
    g_events[event_slot].operation = operation;
    g_events[event_slot].bytes = bytes;
    g_events[event_slot].priority = clamp_int(priority + (status == STATUS_FAULT ? 1 : 0), 0, 10);
    g_events[event_slot].status = status;

    g_devices[slot].busy = 1;
    g_devices[slot].total_requests += 1;
    g_devices[slot].interrupts_raised += 1;

    g_next_seq += 1;
    g_last_error = 0;
    return g_events[event_slot].seq;
}

int advance_clock(int ticks) {
    if (ticks < 0) {
        ticks = 0;
    }
    g_clock += ticks;
    if (g_clock < 0) {
        g_clock = 0;
    }
    g_last_error = 0;
    return g_clock;
}

int handle_next_interrupt(void) {
    int event_slot;
    int device_slot;
    int target_time;
    InterruptEvent event;

    if (count_pending_events() == 0) {
        g_last_error = 40;
        return -1;
    }

    event_slot = pick_ready_event_slot();
    if (event_slot < 0) {
        target_time = earliest_event_time();
        if (target_time >= 0) {
            g_clock = target_time;
        }
        event_slot = pick_ready_event_slot();
    }

    if (event_slot < 0) {
        g_last_error = 41;
        return -1;
    }

    event = g_events[event_slot];
    g_events[event_slot].used = 0;

    g_last_interrupt = event;
    g_last_interrupt_valid = 1;

    device_slot = find_device_slot(event.device_id);
    if (device_slot >= 0) {
        g_devices[device_slot].busy = 0;
        if (event.status == STATUS_SUCCESS) {
            g_devices[device_slot].completed_requests += 1;
        } else {
            g_devices[device_slot].failed_requests += 1;
        }
    }

    g_total_interrupts_handled += 1;
    g_last_error = 0;

    return (event.status == STATUS_SUCCESS) ? 1 : 2;
}

int get_clock(void) {
    return g_clock;
}

int get_pending_interrupts(void) {
    return count_pending_events();
}

int get_ready_interrupts(void) {
    return count_ready_events();
}

int get_total_interrupts_handled(void) {
    return g_total_interrupts_handled;
}

int get_max_devices(void) {
    return MAX_DEVICES;
}

int get_device_id_at(int index) {
    if (index < 0 || index >= MAX_DEVICES) {
        return -1;
    }
    if (!g_devices[index].used) {
        return -1;
    }
    return g_devices[index].id;
}

int get_device_metric(int device_id, int metric_code) {
    int slot = find_device_slot(device_id);
    if (slot < 0) {
        return -1;
    }

    switch (metric_code) {
        case 0:
            return g_devices[slot].busy;
        case 1:
            return g_devices[slot].kind;
        case 2:
            return g_devices[slot].latency;
        case 3:
            return g_devices[slot].total_requests;
        case 4:
            return g_devices[slot].completed_requests;
        case 5:
            return g_devices[slot].failed_requests;
        case 6:
            return g_devices[slot].interrupts_raised;
        default:
            return -1;
    }
}

int get_last_interrupt_field(int field_code) {
    if (field_code == 0) {
        return g_last_interrupt_valid;
    }

    if (!g_last_interrupt_valid) {
        return -1;
    }

    switch (field_code) {
        case 1:
            return g_last_interrupt.seq;
        case 2:
            return g_last_interrupt.ready_at;
        case 3:
            return g_last_interrupt.irq;
        case 4:
            return g_last_interrupt.device_id;
        case 5:
            return g_last_interrupt.operation;
        case 6:
            return g_last_interrupt.bytes;
        case 7:
            return g_last_interrupt.priority;
        case 8:
            return g_last_interrupt.status;
        default:
            return -1;
    }
}

int get_last_error(void) {
    return g_last_error;
}
