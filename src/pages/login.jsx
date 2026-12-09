import { useIntl } from "react-intl";
import { useFormik } from "formik";
import { useContext, useState } from "react";
import {
	Box,
	Button,
	Container,
	IconButton,
	InputAdornment,
	TextField,
	Typography,
} from "@mui/material";
import Visibility from "@mui/icons-material/Visibility";
import VisibilityOff from "@mui/icons-material/VisibilityOff";
import * as Yup from "yup";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { jwtDecode } from "jwt-decode";
import Context from "../context";
import { apiSignIn } from "../api";
import { isStaff } from "../utils/roles";
import { parseRedirect } from "../utils/redirect";

const Login = () => {
	const { formatMessage } = useIntl();
	const { updateLocalStorage } = useContext(Context);
	const navigate = useNavigate();
	const search = useSearch({ from: "/login" });
	const [showPassword, setShowPassword] = useState(false);

	const formik = useFormik({
		initialValues: {
			account: "",
			password: "",
		},
		validationSchema: Yup.object({
			account: Yup.string()
				.max(255)
				.required(formatMessage({ id: "login.accountRequired" })),
			password: Yup.string()
				.max(255)
				.required(formatMessage({ id: "login.passwordRequired" })),
		}),
		onSubmit: async (data) => {
			const result = await apiSignIn(data);
			if (result instanceof Error) {
				return;
			}
			// Keep the user's stored locale; only the token changes on login.
			updateLocalStorage({ token: result.token });

			// The signin body is {id, token} for the admin backdoor and
			// {id, is_admin, group_id, group_role, token} for teams — the JWT
			// payload always carries the role fields, so decode it for the
			// redirect decision. Staff (superadmin or group manager) land in the
			// admin area, teams on the competition screen.
			let staff = isStaff(result);
			try {
				staff = isStaff(jwtDecode(result.token));
			} catch {
				// fall back to the response fields
			}

			// Check if there's a redirect URL. It is a location, not a route
			// name: "/admin/questions?round_id=7" must be navigated as
			// {to: "/admin/questions", search: {round_id: "7"}}, or the router
			// looks for a route literally called "…?round_id=7" and renders the
			// 404 page. parseRedirect also refuses off-site targets.
			const target = parseRedirect(search?.redirect);
			if (target) {
				navigate({ to: target.to, search: target.search });
			} else if (staff) {
				navigate({ to: "/tournament" });
			} else {
				navigate({ to: "/competition" });
			}
		},
	});

	return (
		<Box
			component="main"
			sx={{
				alignItems: "center",
				display: "flex",
				flexGrow: 1,
				minHeight: "100%",
			}}>
			<Container maxWidth="sm">
				<form onSubmit={formik.handleSubmit}>
					<Box sx={{ my: 3 }}>
						<Typography color="textPrimary" variant="h4">
							{formatMessage({ id: "Sign In" })}
						</Typography>
					</Box>
					<TextField
						error={Boolean(formik.touched.account && formik.errors.account)}
						fullWidth
						helperText={formik.touched.account && formik.errors.account}
						label={formatMessage({ id: "Account" })}
						margin="normal"
						name="account"
						type="text"
						autoComplete="username"
						onBlur={formik.handleBlur}
						onChange={formik.handleChange}
						value={formik.values.account}
						variant="outlined"
					/>
					<TextField
						error={Boolean(formik.touched.password && formik.errors.password)}
						fullWidth
						helperText={formik.touched.password && formik.errors.password}
						label={formatMessage({ id: "Password" })}
						margin="normal"
						name="password"
						onBlur={formik.handleBlur}
						onChange={formik.handleChange}
						type={showPassword ? "text" : "password"}
						value={formik.values.password}
						variant="outlined"
						autoComplete="current-password"
						InputProps={{
							endAdornment: (
								<InputAdornment position="end">
									<IconButton
										aria-label={formatMessage({ id: "login.togglePassword" })}
										onClick={() => setShowPassword((show) => !show)}
										edge="end">
										{showPassword ? <VisibilityOff /> : <Visibility />}
									</IconButton>
								</InputAdornment>
							),
						}}
					/>
					<Box sx={{ py: 2 }}>
						<Button
							color="primary"
							disabled={formik.isSubmitting}
							fullWidth
							size="large"
							type="submit"
							variant="contained">
							{formatMessage({ id: "Sign In" })}
						</Button>
					</Box>
					<Typography align="center" variant="body2">
						<a href="/tutorials">{formatMessage({ id: "tutorials.link" })}</a>
					</Typography>
				</form>
			</Container>
		</Box>
	);
};

export default Login;
