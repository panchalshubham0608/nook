import { useCallback, useEffect, useRef, useState } from "react";
import type { ToastType } from "../components/Toast";

export function useToast() {
    const [message, setMessage] = useState("");
    const [visible, setVisible] = useState(false);
    const [type, setType] = useState<ToastType>("info");
    const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    const showToast = useCallback((msg: string, nextType: ToastType = "info") => {
        if (timerRef.current) {
            clearTimeout(timerRef.current);
        }
        setMessage(msg);
        setType(nextType);
        setVisible(true);

        timerRef.current = setTimeout(() => {
            setVisible(false);
            timerRef.current = null;
        }, 2600);
    }, []);

    useEffect(() => {
        return () => {
            if (timerRef.current) {
                clearTimeout(timerRef.current);
            }
        };
    }, []);

    return { toastMessage: message, visible, type, showToast };
}